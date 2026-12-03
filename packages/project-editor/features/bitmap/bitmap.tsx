import fs from "fs";
import path from "path";
import React from "react";
import {
    computed,
    observable,
    action,
    makeObservable,
    runInAction,
    autorun
    //,autorun
} from "mobx";
import { keepAliveComputed } from "project-editor/core/keep-alive";
import { observer } from "mobx-react";
import { dialog, getCurrentWindow } from "@electron/remote";

import * as notification from "eez-studio-ui/notification";
import { Button } from "eez-studio-ui/button";

import {
    ClassInfo,
    IEezObject,
    EezObject,
    registerClass,
    PropertyType,
    MessageType,
    PropertyProps,
    IMessage
} from "project-editor/core/object";
import { makeTagsProperty } from "project-editor/core/tags";
import { validators } from "eez-studio-shared/validation";
import { fileExistsSync } from "eez-studio-shared/util-electron";

import {
    createObject,
    getChildOfObject,
    getProjectStore,
    getUniquePropertyValue,
    Message,
    ProjectStore,
    propertyNotSetMessage
} from "project-editor/store";
import { checkIds, isIdHidden } from "project-editor/project/ids";

import { getThemedColor } from "project-editor/features/style/theme";

import { showGenericDialog } from "project-editor/core/util";

import { MultipleAbsoluteFileInput } from "project-editor/ui-components/FileInput";
import { findStyle } from "project-editor/project/project";

import { ProjectEditor } from "project-editor/project-editor-interface";
import { generalGroup } from "project-editor/ui-components/PropertyGrid/groups";
import {
    isDashboardProject,
    isEezGuiLiteProject,
    isLVGLProject,
    isNotLVGLProject
} from "project-editor/project/project-type-traits";
import { IFieldProperties } from "eez-studio-types";
import type { ProjectEditorFeature } from "project-editor/store/features";
import { getLvglBitmapColorFormats } from "project-editor/lvgl/lvgl-versions";
import {
    CF_RAW,
    CF_RAW_ALPHA,
    CF_RAW_CHROMA,
    CF_TRUE_COLOR_ALPHA
} from "project-editor/lvgl/lvgl-constants";

////////////////////////////////////////////////////////////////////////////////

// "GIF8" (start of the "GIF87a" and "GIF89a" signatures) encoded as base64
const GIF_SIGNATURE_BASE64 = "R0lGOD";

function getImageFileType(filePath: string) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext == ".jpg" || ext == ".jpeg") {
        return "image/jpg";
    }
    if (ext == ".gif") {
        return "image/gif";
    }
    return "image/png";
}

////////////////////////////////////////////////////////////////////////////////

const ExportBitmapFilePropertyGridUI = observer(
    class ExportBitmapFilePropertyGridUI extends React.Component<PropertyProps> {
        export = async () => {
            const bitmap = this.props.objects[0] as Bitmap;

            // for example: data:image/png;base64,
            const i = bitmap.image.indexOf("/");
            const j = bitmap.image.indexOf(";");
            const k = bitmap.image.indexOf(",");

            const ext = bitmap.image.substring(i + 1, j);

            const result = await dialog.showSaveDialog(getCurrentWindow(), {
                filters: [{ name: "All Files", extensions: ["*"] }],
                defaultPath: bitmap.name + "." + ext
            });
            let filePath = result.filePath;

            if (filePath) {
                const bin = Buffer.from(
                    bitmap.image.substring(k + 1),
                    "base64"
                );
                try {
                    await fs.promises.writeFile(filePath, bin);
                    notification.info(`Bitmap file exported.`);
                } catch (error: any) {
                    notification.error(error.toString());
                }
            }
        };

        render() {
            if (this.props.objects.length > 1) {
                return null;
            }
            return (
                <div style={{ marginTop: 10 }}>
                    <Button color="primary" size="small" onClick={this.export}>
                        Export Bitmap File
                    </Button>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export class Bitmap extends EezObject {
    id: number | undefined;
    name: string;
    tags?: string;
    description?: string;
    image: string;
    bpp: number;
    alwaysBuild: boolean;
    style?: string;
    lvglBinaryOutputFormat: number;
    lvglDither: boolean;

    constructor() {
        super();

        makeObservable<Bitmap, "_imageElement">(this, {
            backgroundColor: computed,
            _imageElement: observable,
            imageElement: keepAliveComputed(),
            bitmapData: keepAliveComputed()
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable<Bitmap>(this, {
            id: observable,
            name: observable,
            tags: observable,
            description: observable,
            image: observable,
            bpp: observable,
            alwaysBuild: observable,
            style: observable,
            lvglBinaryOutputFormat: observable,
            lvglDither: observable
        });
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "id",
                type: PropertyType.Number,
                isOptional: true,
                unique: true,
                propertyGridGroup: generalGroup,
                disabled: (bitmap: Bitmap) =>
                    isLVGLProject(bitmap) || isDashboardProject(bitmap) || isEezGuiLiteProject(bitmap) || isIdHidden(bitmap)
            },
            {
                name: "name",
                type: PropertyType.String,
                unique: true
            },
            makeTagsProperty(),
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            {
                name: "image",
                type: PropertyType.Image,
                skipSearch: true,
                disableBitmapPreview: true,
                embeddedImage: (bitmap: Bitmap) => {
                    const project = ProjectEditor.getProject(bitmap);
                    return project.settings.general.embedBitmaps;
                }
            },
            {
                name: "bpp",
                displayName: (bitmap: Bitmap) =>
                    isLVGLProject(bitmap) ? "Color format" : "Bits per pixel",
                type: PropertyType.Enum,
                enumItems: (bitmap: Bitmap) =>
                    isLVGLProject(bitmap)
                        ? getLvglBitmapColorFormats(bitmap)
                        : [{ id: 16 }, { id: 32 }],
                defaultValue: 16,
                disabled: isDashboardProject
            },
            {
                name: "lvglBinaryOutputFormat",
                displayName: (bitmap: Bitmap) => "Binary output format",
                type: PropertyType.Enum,
                enumItems: [
                    { id: 0, label: "RGB332" },
                    { id: 1, label: "RGB565" },
                    { id: 2, label: "RGB565 Swap" },
                    { id: 3, label: "RGB888" }
                ],
                defaultValue: 3,
                disabled: (bitmap: Bitmap) => {
                    if (isNotLVGLProject(bitmap)) {
                        return true;
                    }

                    const project = ProjectEditor.getProject(bitmap);

                    if (project.settings.general.lvglVersion.startsWith("9.")) {
                        return true;
                    }

                    return project.settings.build.imageExportMode != "binary";
                }
            },
            {
                name: "lvglDither",
                displayName: (bitmap: Bitmap) => "Dither image",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (bitmap: Bitmap) => {
                    if (isNotLVGLProject(bitmap)) {
                        return true;
                    }

                    const project = ProjectEditor.getProject(bitmap);

                    if (project.settings.general.lvglVersion.startsWith("9.")) {
                        return true;
                    }

                    return false;
                }
            },
            {
                name: "style",
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "allStyles",
                disabled: (bitmap: Bitmap) =>
                    isLVGLProject(bitmap) ||
                    isDashboardProject(bitmap) ||
                    bitmap.bpp == 32
            },
            {
                name: "alwaysBuild",
                displayName: "Always add to the generated code",
                type: PropertyType.Boolean,
                disabled: object =>
                    isLVGLProject(object) || isDashboardProject(object)
            },
            {
                name: "customUI",
                type: PropertyType.Any,
                computed: true,
                propertyGridRowComponent: ExportBitmapFilePropertyGridUI,
                skipSearch: true,
                hideInPropertyGrid: (bitmap: Bitmap) =>
                    bitmap.image &&
                    typeof bitmap.image == "string" &&
                    bitmap.image.startsWith("data:image/")
                        ? false
                        : true
            }
        ],
        propertiesPanelLabel: (bitmap: Bitmap) => {
            return `Bitmap: ${bitmap.name}`;
        },
        check: (bitmap: Bitmap, messages: IMessage[]) => {
            const projectStore = getProjectStore(bitmap);

            if (bitmap.image) {
                if (!bitmap.image.startsWith("data:image/")) {
                    const absoluteFilePath = ProjectEditor.getProjectStore(bitmap).getAbsoluteFilePath(bitmap.image);
                    if (!fileExistsSync(absoluteFilePath)) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `Bitmap image file '${absoluteFilePath}' not found`,
                                getChildOfObject(bitmap, "image")
                            )
                        );
                    }
                }
            } else {
                messages.push(propertyNotSetMessage(bitmap, "image"));
            }

            ProjectEditor.checkAssetId(
                projectStore,
                "bitmaps",
                bitmap,
                messages
            );
        },
        newItem: async (parent: IEezObject) => {
            const projectStore = getProjectStore(parent);

            const result = await showGenericDialog(projectStore, {
                dialogDefinition: {
                    title: "New Bitmap",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validators.invalidCharacters("."),
                                validators.unique({}, parent)
                            ],
                            visible: (values: any) => {
                                return !(
                                    values.imageFilePaths &&
                                    values.imageFilePaths.length > 1
                                );
                            }
                        },
                        {
                            name: "imageFilePaths",
                            displayName: "Image",
                            type: MultipleAbsoluteFileInput,
                            validators: [validators.required],
                            options: {
                                filters: [
                                    {
                                        name: "Image files",
                                        extensions: ["png", "jpg", "jpeg", "gif"]
                                    },
                                    { name: "All Files", extensions: ["*"] }
                                ]
                            }
                        },
                        ...(projectStore.projectTypeTraits.isLVGL
                            ? [
                                  {
                                      name: "bpp",
                                      displayName: "Color format",
                                      type: "enum",
                                      enumItems:
                                          getLvglBitmapColorFormats(parent)
                                  } as IFieldProperties
                              ]
                            : projectStore.projectTypeTraits.isDashboard
                            ? []
                            : [
                                  {
                                      name: "bpp",
                                      displayName: "Bits per pixel",
                                      type: "enum",
                                      enumItems: [16, 32]
                                  } as IFieldProperties
                              ])
                    ]
                },
                values: {
                    bpp: projectStore.projectTypeTraits.isLVGL
                        ? CF_TRUE_COLOR_ALPHA
                        : 32
                },
                modal: true,
                backdrop: "static"
            });

            const bpp: number = result.values.bpp;

            if (result.values.imageFilePaths.length == 1) {
                const name: string = result.values.name;

                return createBitmap(
                    projectStore,
                    result.values.imageFilePaths[0],
                    undefined,
                    name,
                    bpp
                );
            } else {
                projectStore.undoManager.setCombineCommands(true);

                for (let i = 0; i < result.values.imageFilePaths.length; i++) {
                    const filePath = result.values.imageFilePaths[i];

                    let name = getUniquePropertyValue(
                        projectStore.project.bitmaps,
                        "name",
                        path.parse(filePath).name
                    ) as string;

                    const bitmap = await createBitmap(
                        projectStore,
                        filePath,
                        undefined,
                        name,
                        bpp
                    );
                    if (bitmap) {
                        projectStore.addObject(parent, bitmap);
                    }
                }

                projectStore.undoManager.setCombineCommands(false);

                return undefined;
            }
        },
        icon: "material:image",
        updateObjectValueHook: (bitmap: Bitmap, values: any) => {
            if (values.image != undefined && bitmap.image != values.image) {
                const project = ProjectEditor.getProject(bitmap);

                if (project.projectTypeTraits.isLVGL) {
                    project._store.updateObject(bitmap, {});
                }
            }
        },

        // MIGRATION TO LOW RES
        beforeLoadHook: (bitmap: Bitmap, jsWidget: Partial<Bitmap>) => {
            if ((window as any).__eezProjectMigration) {
                const dispose = autorun(() => {
                    const image = bitmap.imageElement;
                    if (image) {
                        dispose();

                        setTimeout(() => {
                            let canvas = document.createElement("canvas");
                            canvas.width = Math.floor(
                                (image.width *
                                    __eezProjectMigration.displayTargetWidth) /
                                    __eezProjectMigration.displaySourceWidth
                            );
                            canvas.height = Math.floor(
                                (image.height *
                                    __eezProjectMigration.displayTargetHeight) /
                                    __eezProjectMigration.displaySourceHeight
                            );

                            let ctx = canvas.getContext("2d");
                            if (ctx == null) {
                                return;
                            }

                            if (bitmap.backgroundColor !== "transparent") {
                                ctx.fillStyle = bitmap.backgroundColor;
                                ctx.fillRect(0, 0, canvas.width, canvas.height);
                            } else {
                                ctx.clearRect(
                                    0,
                                    0,
                                    canvas.width,
                                    canvas.height
                                );
                            }

                            ctx.drawImage(
                                image,
                                0,
                                0,
                                canvas.width,
                                canvas.height
                            );

                            runInAction(() => {
                                bitmap.image = canvas.toDataURL();
                            });
                        }, 1000);
                    }
                });
            }

            if (bitmap.lvglBinaryOutputFormat == undefined) {
                bitmap.lvglBinaryOutputFormat = 3;
            }

            if (bitmap.lvglDither == undefined) {
                bitmap.lvglDither = false;
            }
        }
    };

    private _imageElement: HTMLImageElement | null | undefined = undefined;
    private _imageElementImage: string;

    get backgroundColor() {
        if (
            !isLVGLProject(this) &&
            !isDashboardProject(this) &&
            this.bpp !== 32
        ) {
            const style = findStyle(
                ProjectEditor.getProject(this),
                this.style || "default"
            );
            if (style && style.backgroundColorProperty) {
                return getThemedColor(
                    getProjectStore(this),
                    style.backgroundColorProperty
                ).colorValue;
            }
        }
        return "transparent";
    }

    get imageSrc() {
        if (!this.image) {
            return "";
        }

        if (this.image.startsWith("data:image/")) {
            return this.image;
        }

        return ProjectEditor.getProjectStore(this).getAbsoluteFilePath(
            this.image
        );
    }

    get imageElement() {
        if (!this.image) {
            return null;
        }

        if (
            this._imageElement === undefined ||
            this.image !== this._imageElementImage
        ) {
            let imageElement = new Image();
            imageElement.src = this.imageSrc;

            imageElement.onload = action(() => {
                this._imageElement = imageElement;
                this._imageElementImage = this.image;
            });

            imageElement.onerror = action(() => {
                this._imageElement = null;
                this._imageElementImage = this.image;
            });

            return undefined;
        }

        return this._imageElement;
    }

    getBitmapData(bpp: number, bitmapColorFormat: string) {
        const image = this.imageElement;
        if (!(image instanceof HTMLImageElement)) {
            return image;
        }

        let canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;

        let ctx = canvas.getContext("2d");
        if (ctx == null) {
            return undefined;
        }

        if (this.backgroundColor !== "transparent") {
            ctx.fillStyle = this.backgroundColor;
            ctx.fillRect(0, 0, image.width, image.height);
        } else {
            ctx.clearRect(0, 0, image.width, image.height);
        }

        ctx.drawImage(image, 0, 0);

        let imageData = ctx.getImageData(0, 0, image.width, image.height).data;

        const isLVGL = isLVGLProject(this);

        const bytesPerPixel = bpp == 32 ? 4 : bpp == 24 ? 3 : isLVGL ? 3 : 2; // for LVGL 16 bit is actually RGB565A8 (24 bit)

        let pixels = new Uint8Array(bytesPerPixel * image.width * image.height);

        const rgb = bitmapColorFormat === "BGR" ? false : true;

        for (let i = 0; i < 4 * image.width * image.height; i += 4) {
            let r = imageData[i];
            let g = imageData[i + 1];
            let b = imageData[i + 2];
            let a = imageData[i + 3];

            if (bpp === 32) {
                if (rgb) {
                    pixels[i] = r;
                    pixels[i + 1] = g;
                    pixels[i + 2] = b;
                    pixels[i + 3] = a;
                } else {
                    pixels[i] = b;
                    pixels[i + 1] = g;
                    pixels[i + 2] = r;
                    pixels[i + 3] = a;
                }
            } else if (bpp == 24) {
                if (rgb) {
                    pixels[3 * (i / 4) + 0] = r;
                    pixels[3 * (i / 4) + 1] = g;
                    pixels[3 * (i / 4) + 2] = b;
                } else {
                    pixels[3 * (i / 4) + 0] = b;
                    pixels[3 * (i / 4) + 1] = g;
                    pixels[3 * (i / 4) + 2] = r;
                }
            } else {
                // rrrrrggggggbbbbb
                pixels[i / 2] = ((g & 28) << 3) | (b >> 3);
                pixels[i / 2 + 1] = (r & 248) | (g >> 5);

                if (isLVGL) {
                    pixels[2 * image.width * image.height + i / 4] = a;
                }
            }
        }

        return {
            width: image.width,
            height: image.height,
            bpp,
            pixels
        };
    }

    get bitmapData() {
        return this.getBitmapData(this.bpp, ProjectEditor.getProject(this).settings.general.bitmapColorFormat);
    }

    async getEmbeddedImage() {
        if (this.image.startsWith("data:image/")) {
            return this.image;
        }

        const absoluteFilePath = ProjectEditor.getProjectStore(this).getAbsoluteFilePath(this.image);

        const imageData = await fs.promises.readFile(
            absoluteFilePath,
            "base64"
        );

        return `data:${getImageFileType(absoluteFilePath)};base64,` + imageData;
    }

    get isGif() {
        if (!this.image) {
            return false;
        }

        if (this.image.startsWith("data:image/")) {
            // GIF files added before "image/gif" was used are marked as "image/png"
            return this.image.startsWith(
                GIF_SIGNATURE_BASE64,
                this.image.indexOf(",") + 1
            );
        }

        return path.extname(this.image).toLowerCase() == ".gif";
    }

    // The LVGL Gif widget needs the GIF file as it is, and only the RAW color
    // formats put the file as it is into the build.
    get isLvglRawGif() {
        return (
            isLVGLProject(this) &&
            (this.bpp == CF_RAW ||
                this.bpp == CF_RAW_ALPHA ||
                this.bpp == CF_RAW_CHROMA) &&
            this.isGif
        );
    }

    // the bytes of the image file
    getImageFileData() {
        if (this.image.startsWith("data:image/")) {
            return Buffer.from(
                this.image.substring(this.image.indexOf(",") + 1),
                "base64"
            );
        }

        return fs.readFileSync(
            ProjectEditor.getProjectStore(this).getAbsoluteFilePath(this.image)
        );
    }
}

registerClass("Bitmap", Bitmap);

export async function createBitmap(
    projectStore: ProjectStore,
    filePath: string,
    fileType?: string,
    name?: string,
    bpp?: number
) {
    if (bpp == undefined) {
        bpp = projectStore.projectTypeTraits.isLVGL ? CF_TRUE_COLOR_ALPHA : 32;
    }

    if (!name) {
        name = getUniquePropertyValue(
            projectStore.project.bitmaps,
            "name",
            path.parse(filePath).name
        ) as string;
    }

    try {
        let image;

        if (projectStore.project.settings.general.embedBitmaps) {
            const result = fs.readFileSync(filePath, "base64");
            if (fileType == undefined) {
                fileType = getImageFileType(filePath);
            }
            image = `data:${fileType};base64,` + result;
        } else {
            image = projectStore.getFilePathRelativeToProjectPath(filePath);
        }

        const bitmapProperties: Partial<Bitmap> = {
            name,
            image,
            bpp,
            alwaysBuild: false
        };

        const bitmap = createObject<Bitmap>(
            projectStore,
            bitmapProperties,
            Bitmap
        );

        return bitmap;
    } catch (err: any) {
        notification.error(err);
        return undefined;
    }
}

export async function createBitmapFromFile(
    projectStore: ProjectStore,
    file: File,
    filePath: string
) {
    let bpp = projectStore.projectTypeTraits.isLVGL ? CF_TRUE_COLOR_ALPHA : 32;

    let name = getUniquePropertyValue(
        projectStore.project.bitmaps,
        "name",
        path.parse(file.name).name
    ) as string;

    try {

        let image;

        if (projectStore.project.settings.general.embedBitmaps) {
            let fileType = file.type;
            if (file.type == undefined) {
                fileType = getImageFileType(file.name);
            }

            const arrayBuffer = await file.arrayBuffer();
            const base64 = btoa(
                String.fromCharCode(...Array.from(new Uint8Array(arrayBuffer)))
            );

            image = `data:${fileType};base64,` + base64;
        } else {
            image = projectStore.getFilePathRelativeToProjectPath(filePath);
        }

        const bitmapProperties: Partial<Bitmap> = {
            name,
            image,
            bpp,
            alwaysBuild: false
        };

        const bitmap = createObject<Bitmap>(
            projectStore,
            bitmapProperties,
            Bitmap
        );

        return bitmap;
    } catch (err: any) {
        notification.error(err.toString());
        return undefined;
    }
}

////////////////////////////////////////////////////////////////////////////////

export interface BitmapData {
    width: number;
    height: number;
    bpp: number;
    style?: string;
    pixels: Uint8Array;
}

export function getBitmapData(
    bitmap: Bitmap,
    bppOverride?: number,
    bitmapColorFormatOverride?: string
): BitmapData {
    const bitmapData =
        bppOverride != undefined || bitmapColorFormatOverride != undefined
            ? bitmap.getBitmapData(
                    bppOverride != undefined ? bppOverride : bitmap.bpp,
                    bitmapColorFormatOverride != undefined
                        ? bitmapColorFormatOverride
                        : ProjectEditor.getProject(bitmap).settings.general
                            .bitmapColorFormat
                )
            : bitmap.bitmapData;


    if (bitmapData) {
        return bitmapData;
    }

    return {
        width: 1,
        height: 1,
        bpp: 32,
        pixels: new Uint8Array([0, 0, 0, 0])
    };
}

// this function makes sure that bitmap is eventually loaded
export async function getBitmapDataAsync(
    bitmap: Bitmap,
    bppOverride?: number,
    bitmapColorFormatOverride?: string
): Promise<BitmapData> {
    while (true) {
        const bitmapData =
            bppOverride != undefined || bitmapColorFormatOverride != undefined
                ? bitmap.getBitmapData(
                      bppOverride != undefined ? bppOverride : bitmap.bpp,
                      bitmapColorFormatOverride != undefined
                          ? bitmapColorFormatOverride
                          : ProjectEditor.getProject(bitmap).settings.general
                                .bitmapColorFormat
                  )
                : bitmap.bitmapData;
        if (bitmapData) {
            return bitmapData;
        }
        if (bitmapData === null) {
            return {
                width: 1,
                height: 1,
                bpp: 32,
                pixels: new Uint8Array([0, 0, 0, 0])
            };
        }

        // still loading, wait for 10 ms
        await new Promise(resolve => setTimeout(resolve, 10));
    }
}

export async function preloadAllBitmaps(projectStore: ProjectStore) {
    const bitmaps: Bitmap[] = [];
    for (const project of projectStore.project._store.openProjectsManager
        .projects) {
        bitmaps.push(...project.bitmaps);
    }

    return Promise.all(bitmaps.map(bitmap => getBitmapDataAsync(bitmap)));
}

////////////////////////////////////////////////////////////////////////////////

const feature: ProjectEditorFeature = {
    name: "eezstudio-project-feature-bitmap",
    version: "0.1.0",
    description: "Bitmaps support for your project",
    author: "EEZ",
    authorLogo: "../eez-studio-ui/_images/eez_logo.png",
    displayName: "Bitmaps",
    mandatory: false,
    key: "bitmaps",
    type: PropertyType.Array,
    typeClass: Bitmap,
    icon: "material:image",
    create: () => [],
    check: (projectStore, object: EezObject[], messages: IMessage[]) => {
        if (object.length > 65535) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    "Max. 65535 bitmaps are supported",
                    object
                )
            );
        }

        checkIds(projectStore, "bitmap", object, messages);

        if (
            !projectStore.projectTypeTraits.isDashboard &&
            !projectStore.projectTypeTraits.isLVGL &&
            !findStyle(projectStore.project, "default")
        ) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    "'Default' style is missing.",
                    object
                )
            );
        }
    }
};

export default feature;
