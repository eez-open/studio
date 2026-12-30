import fs from "fs";
import path from "path";

import type { AssetsMap } from "eez-studio-types";
import { studioVersion } from "eez-studio-shared/util";

import { getDependencies, getStyleSheets } from "dashboard-runtime/registry";
import {
    APP_CONFIG_FILE_NAME,
    AppConfig,
    ASSETS_FILE_NAME,
    ASSETS_MAP_FILE_NAME,
    COMPILED_DASHBOARD_FILE_NAME,
    DASHBOARD_FOLDER_URL
} from "dashboard-runtime/electron/app-files";
import type { CompiledDashboard } from "dashboard-runtime/compiled-dashboard";

import { IMessage, MessageType } from "project-editor/core/object";
import { visitObjects } from "project-editor/core/search";
import { ProjectStore, Section } from "project-editor/store";

import { buildCompiledDashboard } from "project-editor/build/dashboard";
import { checkStandaloneApp } from "project-editor/build/standalone-app-check";

////////////////////////////////////////////////////////////////////////////////

// Makes the Electron project of a dashboard:
//
//   package.json            Created once, later only the settings entered in the
//                           project and the npm packages used by the dashboard
//                           are changed.
//   electron-builder.yml    Created once, later only appId and copyright are
//                           changed.
//   icon.png, src/          Created once.
//   generated/              Replaced at each export.
//
// Studio itself is not a part of the application, only
// packages/dashboard-runtime and the npm packages it needs.

const ELECTRON_BUILDER_VERSION = "26.15.3";

// used by the compiled code of the runtime, for all dashboards
const BASE_DEPENDENCIES = ["fast-deep-equal", "tslib"];

const STUDIO_FOLDER = path.join(__dirname, "../../..");
const RUNTIME_FOLDER = path.join(__dirname, "../../dashboard-runtime");
const WASM_FOLDER = path.join(__dirname, "../flow/runtime/wasm");
const FONTS_FOLDER = path.join(
    __dirname,
    "../../eez-studio-ui/_stylesheets"
);

// returns false if there are errors, they are in the Output panel
export async function exportStandaloneApp(
    projectStore: ProjectStore,
    folderPath: string
) {
    const output = projectStore.outputSectionsStore;

    // this also clears the Output panel
    const buildResult = await projectStore.buildAssets();

    const writeOutput = (type: MessageType, text: string) =>
        output.write(Section.OUTPUT, type, text);
    const hasErrors = () => output.getSection(Section.OUTPUT).numErrors > 0;

    if (!buildResult || hasErrors()) {
        return false;
    }

    output.setLoading(Section.OUTPUT, true);
    try {
        for (const { type, text, object } of getMessages(projectStore)) {
            output.write(Section.OUTPUT, type, text, object);
        }

        if (!hasErrors()) {
            await new StandaloneAppExport(
                projectStore,
                folderPath,
                buildResult.GUI_ASSETS_DATA,
                buildResult.GUI_ASSETS_DATA_MAP_JS,
                text => writeOutput(MessageType.WARNING, text)
            ).export();

            writeOutput(
                MessageType.INFO,
                `Standalone application exported to "${folderPath}"`
            );
            writeOutput(
                MessageType.INFO,
                `Commands in this folder: "npm install" after the first export and after a change of the npm packages, "npm start" to start the application, "npm run dist" to make the installer`
            );
        }
    } catch (err: any) {
        console.error(err);
        writeOutput(MessageType.ERROR, `Export failed: ${err}`);
    } finally {
        output.setLoading(Section.OUTPUT, false);
    }

    return !hasErrors();
}

function getMessages(projectStore: ProjectStore) {
    const messages: IMessage[] = [];
    for (const project of projectStore.openProjectsManager.projects) {
        for (const object of visitObjects(project)) {
            checkStandaloneApp(object, messages);
        }
    }
    return messages;
}

////////////////////////////////////////////////////////////////////////////////

interface PackageJson {
    name: string;
    productName?: string;
    version?: string;
    description?: string;
    author?: unknown;
    dependencies?: { [name: string]: string };
    // names of the dependencies added by the export, the other are added by the
    // user
    eezStudio?: { dependencies: string[] };
    [name: string]: unknown;
}

class StandaloneAppExport {
    private title: string;
    private dashboard: CompiledDashboard;

    constructor(
        private projectStore: ProjectStore,
        private folderPath: string,
        private assets: Buffer,
        private assetsMap: AssetsMap,
        private warning: (text: string) => void
    ) {
        this.title =
            projectStore.project.settings.general.title || projectStore.title;
        this.dashboard = buildCompiledDashboard(
            projectStore,
            assetsMap,
            "eez-dashboard-style-"
        );
    }

    async export() {
        const packageJson = await this.readPackageJson();

        // The first, because the next export accepts the folder only with this
        // file, also if this export fails.
        await this.writePackageJson(packageJson);

        await fs.promises.rm(this.getPath("generated"), {
            recursive: true,
            force: true
        });

        await this.copyRuntime();
        await this.writeDashboard();
        await this.writeFonts();
        await this.writeFile(
            "generated/styles.css",
            [
                "runtime/styles/bootstrap.min.css",
                ...getStyleSheets(this.dashboard).map(
                    fileName => `../node_modules/${fileName}`
                ),
                "runtime/styles/widgets.css",
                "runtime/styles/app.css",
                "dashboard/fonts.css"
            ]
                .map(fileName => `@import "${fileName}";\n`)
                .join("")
        );
        await this.writeLicenses();

        await this.writeBuilderConfig();
        await this.writeOnce("src/main.js", () => MAIN_JS);
        await this.writeOnce("src/index.html", () => INDEX_HTML);
        await this.writeOnce(".gitignore", () => "node_modules/\ndist/\n");
        await this.writeOnce("icon.png", () => this.getIcon());
    }

    ////////////////////////////////////////////////////////////////////////////

    private getPath(relativePath: string) {
        return path.join(this.folderPath, relativePath);
    }

    private async writeFile(relativePath: string, data: string | Buffer) {
        const filePath = this.getPath(relativePath);
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        await fs.promises.writeFile(filePath, data);
    }

    // a file that the user can change
    private async writeOnce(
        relativePath: string,
        getData: () => string | Buffer | Promise<string | Buffer>
    ) {
        if (!fs.existsSync(this.getPath(relativePath))) {
            await this.writeFile(relativePath, await getData());
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    // undefined if this is the first export
    private async readPackageJson() {
        let packageJson: PackageJson | undefined;
        if (fs.existsSync(this.getPath("package.json"))) {
            packageJson = JSON.parse(
                await fs.promises.readFile(
                    this.getPath("package.json"),
                    "utf8"
                )
            );
        }

        if (!packageJson?.eezStudio) {
            // The folder can have other files, for example the project file. But
            // "generated" is deleted, and the other files are used if they exist,
            // so they must not belong to something else.
            const existing = [
                "package.json",
                "generated",
                "src/main.js",
                "src/index.html",
                "electron-builder.yml"
            ].filter(relativePath => fs.existsSync(this.getPath(relativePath)));
            if (existing.length > 0) {
                throw new Error(
                    `the folder "${
                        this.folderPath
                    }" already has files with the same names, not made by this command: ${existing.join(
                        ", "
                    )}`
                );
            }
        }

        return packageJson;
    }

    private async writePackageJson(packageJson: PackageJson | undefined) {
        const { general, build } = this.projectStore.project.settings;

        const result: PackageJson = packageJson ?? {
            name: getPackageName(this.title),
            productName: getProductName(this.title),
            version: "1.0.0",
            description: this.title,
            author: "",
            private: true,
            main: "src/main.js",
            scripts: {
                start: "electron .",
                pack: "electron-builder --dir",
                dist: "electron-builder"
            },
            dependencies: {},
            devDependencies: {
                electron: process.versions.electron,
                "electron-builder": ELECTRON_BUILDER_VERSION
            }
        };

        // what is not entered in the project can be changed in package.json
        if (general.title) {
            result.productName = getProductName(general.title);
        }
        if (general.description) {
            result.description = general.description;
        }
        if (general.author) {
            result.author = general.author;
        }
        if (build.standaloneAppVersion) {
            result.version = build.standaloneAppVersion;
        }

        const dependencies = result.dependencies ?? {};
        for (const name of result.eezStudio?.dependencies ?? []) {
            delete dependencies[name];
        }

        const studioDependencies: { [name: string]: string } = JSON.parse(
            await fs.promises.readFile(
                path.join(STUDIO_FOLDER, "package.json"),
                "utf8"
            )
        ).dependencies;

        const names = this.getDependencies().filter(
            name => !(name in dependencies)
        );
        for (const name of names) {
            dependencies[name] = studioDependencies[name];
        }

        result.dependencies = Object.fromEntries(
            Object.entries(dependencies).sort(([a], [b]) => (a < b ? -1 : 1))
        );
        result.eezStudio = { dependencies: names.sort() };

        await this.writeFile(
            "package.json",
            JSON.stringify(result, undefined, 4) + "\n"
        );
    }

    private getDependencies() {
        const usesDynamicCSS = this.dashboard.styles.some(
            style => style.dynamicCSSPropertyName
        );
        return [
            ...BASE_DEPENDENCIES,
            ...getDependencies(this.dashboard),
            ...(usesDynamicCSS ? ["@emotion/css"] : [])
        ];
    }

    private async writeBuilderConfig() {
        const { standaloneAppId, standaloneAppCopyright } =
            this.projectStore.project.settings.build;

        const defaultAppId = `com.example.${getPackageName(this.title)}`;

        await this.writeOnce("electron-builder.yml", () =>
            ELECTRON_BUILDER_YML.replace(
                "${appId}",
                standaloneAppId || defaultAppId
            )
        );

        const config = await fs.promises.readFile(
            this.getPath("electron-builder.yml"),
            "utf8"
        );

        // what is not entered in the project can be changed in this file
        let newConfig = config;
        if (standaloneAppId) {
            newConfig = setYamlValue(newConfig, "appId", standaloneAppId);
        }
        if (standaloneAppCopyright) {
            newConfig = setYamlValue(
                newConfig,
                "copyright",
                standaloneAppCopyright
            );
        }
        if (newConfig != config) {
            await this.writeFile("electron-builder.yml", newConfig);
        }

        if (!standaloneAppId && config.includes(defaultAppId)) {
            this.warning(
                `Application ID is not entered in the Build settings, "${defaultAppId}" is used`
            );
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private async copyRuntime() {
        for (const filePath of await getFiles(RUNTIME_FOLDER)) {
            const extension = path.extname(filePath);
            if (extension == ".js" || extension == ".css") {
                await this.copyTextFile(
                    path.join(RUNTIME_FOLDER, filePath),
                    path.join("generated/runtime", filePath)
                );
            }
        }

        await this.copyTextFile(
            path.join(
                STUDIO_FOLDER,
                "node_modules/bootstrap/dist/css/bootstrap.min.css"
            ),
            "generated/runtime/styles/bootstrap.min.css"
        );

        for (const fileName of ["eez_runtime.js", "eez_runtime.wasm"]) {
            await this.copyFile(
                path.join(WASM_FOLDER, fileName),
                `generated/runtime/wasm/${fileName}`
            );
        }
    }

    // (fs.copyFile and fs.cp can't be used for the files in app.asar)
    private async copyFile(sourceFilePath: string, relativePath: string) {
        await this.writeFile(
            relativePath,
            await fs.promises.readFile(sourceFilePath)
        );
    }

    private async copyTextFile(sourceFilePath: string, relativePath: string) {
        const text = await fs.promises.readFile(sourceFilePath, "utf8");
        // the map files are not copied
        await this.writeFile(
            relativePath,
            text.replace(/\/[/*][#@] sourceMappingURL=.*/g, "")
        );
    }

    ////////////////////////////////////////////////////////////////////////////

    private async writeDashboard() {
        const { general, build } = this.projectStore.project.settings;
        const [firstPage] = this.projectStore.project.userPages;

        const config: AppConfig = {
            title: this.title,
            windowWidth: build.standaloneAppWidth || firstPage.width,
            windowHeight: build.standaloneAppHeight || firstPage.height,
            fullScreen: !!build.standaloneAppFullScreen,
            singleInstance: !!build.standaloneAppSingleInstance,
            darkTheme: !!general.darkTheme
        };

        await this.copyBitmaps();

        const writeDashboardFile = (fileName: string, data: string | Buffer) =>
            this.writeFile(`generated/dashboard/${fileName}`, data);

        await writeDashboardFile(
            APP_CONFIG_FILE_NAME,
            JSON.stringify(config, undefined, 4)
        );
        await writeDashboardFile(
            COMPILED_DASHBOARD_FILE_NAME,
            JSON.stringify(this.dashboard)
        );
        await writeDashboardFile(
            ASSETS_MAP_FILE_NAME,
            JSON.stringify(this.assetsMap)
        );
        await writeDashboardFile(ASSETS_FILE_NAME, this.assets);
    }

    // The bitmaps not embedded in the project are used with the path of the file.
    private async copyBitmaps() {
        const { bitmaps, themes } = this.dashboard;

        const urls = new Map<string, string>();

        for (const [name, bitmap] of Object.entries(bitmaps)) {
            if (!path.isAbsolute(bitmap)) {
                continue;
            }

            let url = urls.get(bitmap);
            if (!url) {
                if (!fs.existsSync(bitmap)) {
                    this.warning(`File of the bitmap "${name}" is not found`);
                    continue;
                }
                const fileName = `${urls.size}${path.extname(bitmap)}`;
                await this.copyFile(
                    bitmap,
                    `generated/dashboard/bitmaps/${fileName}`
                );
                url = `${DASHBOARD_FOLDER_URL}bitmaps/${fileName}`;
                urls.set(bitmap, url);
            }
            bitmaps[name] = url;
        }

        for (const theme of themes) {
            for (const [filePath, url] of urls) {
                theme.cssRules = theme.cssRules.map(rule =>
                    rule.split(filePath).join(url)
                );
            }
        }
    }

    private async writeFonts() {
        const text =
            JSON.stringify(this.dashboard) + this.assets.toString("latin1");

        const rules: string[] = [];
        for (const { family, fileName, format, usedIf } of FONTS) {
            if (!usedIf || usedIf.some(usedText => text.includes(usedText))) {
                await this.copyFile(
                    path.join(FONTS_FOLDER, fileName),
                    `generated/dashboard/fonts/${fileName}`
                );
                rules.push(`@font-face {
    font-family: "${family}";
    font-style: normal;
    font-weight: 400;
    src: url("fonts/${fileName}") format("${format}");
}
`);
            }
        }
        await this.writeFile("generated/dashboard/fonts.css", rules.join("\n"));
    }

    ////////////////////////////////////////////////////////////////////////////

    private async writeLicenses() {
        const line = "=".repeat(80);
        const sections: string[] = [];
        for (const { title, fileNames } of LICENSES) {
            const texts = await Promise.all(
                fileNames.map(fileName =>
                    fs.promises.readFile(
                        path.join(RUNTIME_FOLDER, fileName),
                        "utf8"
                    )
                )
            );
            sections.push(
                `${line}\n${title}\n${line}\n\n${texts
                    .map(text => text.trim())
                    .join("\n\n")}\n`
            );
        }
        await this.writeFile(
            "generated/LICENSES.txt",
            `Licenses of the software in this folder, exported from EEZ Studio ${studioVersion}. The npm packages have their own licenses, they are in the folder node_modules.\n\n${sections.join(
                "\n"
            )}`
        );
    }

    ////////////////////////////////////////////////////////////////////////////

    private async getIcon() {
        const { icon } = this.projectStore.project.settings.general;
        return icon
            ? await convertIcon(icon)
            : await fs.promises.readFile(path.join(STUDIO_FOLDER, "icon.png"));
    }
}

////////////////////////////////////////////////////////////////////////////////

// Paths of all the files, relative to the folder.
async function getFiles(folderPath: string, subfolder = ""): Promise<string[]> {
    const entries = await fs.promises.readdir(
        path.join(folderPath, subfolder),
        { withFileTypes: true }
    );
    const files = await Promise.all(
        entries.map(async entry => {
            const entryPath = path.join(subfolder, entry.name);
            return entry.isDirectory()
                ? await getFiles(folderPath, entryPath)
                : [entryPath];
        })
    );
    return files.flat();
}

// Changes a top level text value, the rest of the file stays as it is.
function setYamlValue(yaml: string, name: string, value: string) {
    // (JSON text is also a valid YAML text)
    const line = `${name}: ${JSON.stringify(value)}`;
    const regexp = new RegExp(`^${name}:.*$`, "m");
    return regexp.test(yaml)
        ? yaml.replace(regexp, () => line)
        : `${yaml.trimEnd()}\n${line}\n`;
}

function getPackageName(title: string) {
    return (
        title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "dashboard"
    );
}

// it is used as the name of the exe file and of the folder with the settings
function getProductName(title: string) {
    return title.replace(/[<>:"/\\|?*]/g, "").trim() || "Dashboard";
}

// electron-builder makes the icons for all the platforms from a PNG file that has
// at least 512 x 512 pixels
async function convertIcon(imageUrl: string) {
    const SIZE = 512;

    const image = new Image();
    image.src = imageUrl;
    await image.decode();

    const scale = SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;

    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(
        image,
        (SIZE - width) / 2,
        (SIZE - height) / 2,
        width,
        height
    );

    return Buffer.from(canvas.toDataURL("image/png").split(",")[1], "base64");
}

////////////////////////////////////////////////////////////////////////////////

interface FontFile {
    family: string;
    fileName: string;
    format: string;
    // The font is copied only if the dashboard contains one of these texts.
    usedIf?: string[];
}

const FONTS: FontFile[] = [
    {
        family: "EEZ Studio Font",
        fileName: "Roboto-Regular.ttf",
        format: "truetype"
    },
    {
        family: "EEZ Studio Font Monospace",
        fileName: "RobotoMono-Regular.ttf",
        format: "truetype",
        usedIf: ["EEZ Studio Font Monospace", "<pre", "TerminalWidget"]
    },
    {
        family: "Font Awesome Icons",
        fileName: "FontAwesome5-Solid+Brands+Regular.woff",
        format: "woff",
        usedIf: ["Font Awesome Icons"]
    },
    {
        family: "Material Icons",
        fileName: "MaterialIcons-Regular.woff2",
        format: "woff2",
        usedIf: ["Material Icons"]
    }
];

const LICENSES = [
    {
        title: "EEZ Studio dashboard runtime",
        fileNames: ["LICENSE.TXT", "THIRD-PARTY.md"]
    },
    {
        title: "eez-framework (eez_runtime.js, eez_runtime.wasm)",
        fileNames: ["licenses/eez-framework.txt"]
    },
    { title: "Bootstrap", fileNames: ["licenses/bootstrap.txt"] },
    { title: "Fonts", fileNames: ["licenses/fonts.txt"] },
    { title: "Apache License 2.0", fileNames: ["LICENSE-APACHE.TXT"] }
];

////////////////////////////////////////////////////////////////////////////////

const MAIN_JS = `// Main process of the application. This file is not changed by the next export
// from EEZ Studio, so your code can be added here.

const path = require("path");
const {
    startDashboardApp
} = require("../generated/runtime/electron/main.js");

startDashboardApp({
    indexHtml: path.join(__dirname, "index.html"),
    icon: path.join(__dirname, "../icon.png")
});
`;

const INDEX_HTML = `<!DOCTYPE html>
<!-- This file is not changed by the next export from EEZ Studio, so your styles
     and scripts can be added here. -->
<html>
    <head>
        <meta charset="utf-8" />
        <link rel="stylesheet" href="../generated/styles.css" />
    </head>
    <body>
        <div id="dashboard"></div>
        <script>
            const {
                startDashboard
            } = require("../generated/runtime/electron/renderer.js");
            startDashboard(document.getElementById("dashboard"));
        </script>
    </body>
</html>
`;

const ELECTRON_BUILDER_YML = `# Configuration of the installer, see https://www.electron.build/configuration
# The next export from EEZ Studio changes only appId and copyright, and only if they
# are entered in the settings of the project.
appId: "\${appId}"
icon: icon.png
# the npm packages used by the dashboards have prebuilt native modules
npmRebuild: false
files:
  - icon.png
  - src/**
  - generated/**
  - "!**/node_modules/**/*.{map,ts,mts,cts,flow,c,cc,cpp,h,gyp,gypi,vcxproj,filters}"
  - "!**/node_modules/*/{CHANGELOG.md,README.md,README,readme.md,readme}"
  - "!**/node_modules/*/{test,__tests__,tests,powered-test,example,examples}"
  - "!**/node_modules/.bin"
  - "!**/node_modules/node-addon-api/**"
  - "!node_modules/@serialport/bindings-cpp/prebuilds/**"
  - "node_modules/@serialport/bindings-cpp/prebuilds/\${platform}-*/**"
  - "!node_modules/csv-parse/dist/{esm,iife,umd}"
  - "!node_modules/csv-stringify/dist/{esm,iife,umd}"
  - "!node_modules/mqtt/dist"
  - "!node_modules/js-sdsl/dist/{esm,umd}"
  - "!node_modules/@emotion/babel-plugin/**"
  - "!node_modules/babel-plugin-macros/**"
  - "!node_modules/@babel/{code-frame,generator,helper-module-imports,helper-string-parser,helper-validator-identifier,parser,template,traverse,types}/**"
  - "!node_modules/tabulator-tables/src"
  - "!node_modules/tabulator-tables/dist/js/**"
  - "node_modules/tabulator-tables/dist/js/tabulator.js"
  - "!node_modules/xterm/src/**"
win:
  target: nsis
mac:
  target: dmg
linux:
  target:
    - AppImage
    - deb
`;
