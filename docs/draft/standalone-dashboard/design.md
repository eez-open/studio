# Standalone dashboards: design

Status: draft for review, 2026-12-30. All steps (section 11) and the style properties (section 7) are implemented.

## 1. Goal

For a dashboard project, Studio generates an Electron project that is ready to build. The generated app contains only the code needed to run that dashboard:

- the existing WASM engine (`eez_runtime.wasm`) for EEZ Flow
- a new **dashboard runtime**: plain TypeScript and DOM, with no React, MobX or Studio code
- the compiled dashboard

Studio uses the same dashboard runtime when it runs a dashboard, and the same widgets in the page editor and in the Debug mode, so there is one implementation of each widget and action.

### Decided

| Topic | Decision |
| --- | --- |
| License of the new runtime | MIT |
| Docking layout | Not in the standalone runtime. Reported as unsupported |
| Custom CSS | Removed, there are style properties instead (section 7). Projects are converted automatically when they are loaded, and the user is informed |
| States of dashboard styles | In every style, also in a widget's own style (section 7.2) |
| Instrument features | Not available standalone. Reported to the user (section 8) |
| Instrument dashboards | They also change to the new runtime, in step 5. Studio registers the instrument widgets |
| Icons | Font Awesome and bitmaps first |
| `dashboard-standalone-app` on GitHub | Archived after step 4, with a link to the export |

### Not in the first version

- Docking layout, EEZ Chart, Embedded Dashboard, flow extensions such as Postgres
- LVGL and EEZ-GUI projects
- Running in a web browser. The design should not prevent it, but files, serial ports and sockets need Electron

## 2. How it worked before

| Step | Before | Problem for a standalone app |
| --- | --- | --- |
| Build | `GUI_ASSETS_DATA` (binary) and `GUI_ASSETS_DATA_MAP_JS` (assets map) | No widget tree, geometry, styles or CSS. Those are read from the `.eez-project` |
| Addressing | Object path in the project, then the assets map gives the flow and component index | Needs the project object model |
| Rendering | `render()` in each widget class, React and MobX | Same class also has the editor properties, checks and migrations |
| Actions | `execute(context)` in `classInfo` | `execute` itself is independent, but its file imports the editor |
| Styles | Emotion `<Global>`, class names contain `_transientId` | Emotion's React package. Names differ in each session |
| Flow states | Debugger messages from the engine | Parser is part of `RemoteRuntime`, which needs `ProjectStore` |

What could stay as it was: the engine, the binary assets, the assets map, `IDashboardComponentContext`, and the property evaluation with changed-value detection in `wasm-worker.ts`. Despite its name, that "worker" runs in the renderer thread, and that did not have to change.

## 3. Parts

```
packages/dashboard-runtime/     MIT. Relative imports only
    runtime.ts                  start, main loop, updates
    registry.ts                 registered widgets, actions and object types, and their interfaces
    compiled-dashboard.ts       format of dashboard.json
    engine/                     functions called by WASM, values, flow states, component context, persistent variables, keyboard
    view/                       pages, geometry, timeline, property subscriptions
    widgets/                    one file per widget
    actions/                    one file per action or group (modbus, serial, tcp, ...)
    object-types/               SerialConnection, TCPSocket, MQTTConnection
    styles/                     default widget CSS (also used by Studio), CSS of the standalone app
    host.ts                     what the runtime needs from its surroundings
    electron/                   standalone app: main process, page, dialogs, settings file
    licenses/                   of the parts that are not npm packages, for the exported app

packages/project-editor/
    build/dashboard.ts          compiles the project into dashboard.json (section 4)
    build/dashboard-export.ts   generates the Electron project (section 9)
    build/standalone-app-check.ts   reports what is not available in a standalone app (section 8)
    flow/runtime/wasm-runtime.tsx       the host in Studio (startDashboardRuntime)
    flow/runtime/dashboard-services.tsx dialogs, printing and the path to Python in Studio
    flow/runtime-viewer/studio-widget.tsx   shows the widgets that need Studio inside of a page of the runtime (section 5.2)
    flow/components/widgets/dashboard/runtime-widget.tsx   shows a widget of the runtime inside of a page rendered by React (section 5.7)
    features/variable/runtime-object-types.ts   registers the object types of the runtime in Studio
```

Rules:

1. `dashboard-runtime` never imports from another Studio package. It is checked with `npx tsc -p packages/dashboard-runtime`, which sees only this folder. The types it needs from `eez-studio-types` are therefore repeated in its own `types.ts`.
2. Studio may import from `dashboard-runtime`.
3. Large libraries (Plotly, Tabulator, jsmodbus, mqtt, ...) are loaded only by the file that needs them, so the export knows which ones a dashboard uses.

`tsc` output of this folder can be copied into the exported app as it is. No bundler is required, and Studio does not have one now.

## 4. Compiled dashboard

`dashboard.json` is new. It is written next to the binary assets and the assets map, and has everything the view needs. All references are indexes; there are no object paths.

The format is in [compiled-dashboard.ts](../../../packages/dashboard-runtime/compiled-dashboard.ts):

| Part | Content |
| --- | --- |
| `pages` | Pages and user widgets: flow index, size, scale to fit, class name, widgets |
| `CompiledWidget` | Type (class name in Studio), CSS class name if the project has an older name of the type, component index, position and size, resizing, timeline, styles, names of the properties with an expression, static properties, events with a handler, children |
| `styles` | Class name, which includes the properties of the parent styles, conditional styles, expression of the icon |
| `themes` | For each theme: CSS rules with the colors already filled in, background color of each page, colors used outside of the CSS (Line Chart) |
| `bitmaps` | URL of each image by name, because the flow can select a bitmap by its name |
| `globalVariables` | Variables that are persistent or have an object type. The others are handled only by the engine |
| `componentTypes` | Current class name for each older name of a component used in the project |
| `requires` | Widgets, actions and object types used, to find what is not supported and which npm packages are needed |

A bitmap that is not embedded in the project is the path of the file. The export copies the file and replaces the path, also in the CSS. The title and the size of the window are in `app.json`, which only the exported app has.

- **Expressions** are not in this file. A widget asks for them by property name, and the assets map already has `propertyIndexes`.
- **`properties`** has only properties that the widget declares as static, such as the slider orientation, and the converted ones, such as the Tabulator options (`getConvertedProperties` of the widget in the project editor).
- **Themes** are complete CSS, one for each theme. A theme change replaces the style sheet, so the runtime doesn't need the other project colors.
- **`formatVersion`** must match the runtime. The export always copies both from the same Studio, so there is no migration code in the runtime.
- The project file is not shipped. Expressions are compiled, but variable, page and action names stay readable in the assets map.

## 5. Runtime

### 5.1 Host

Everything that differs between Studio and the standalone app goes through one interface:

The interface is in [host.ts](../../../packages/dashboard-runtime/host.ts). It has settings, error, end of the flow, `services` for the actions (dialogs, printing to PDF, the path to Python), and the hooks for Studio: other components (`getClassByName`), requests of the engine, and all engine messages for the debugger. The host also gives the initial values of the global variables, and saves the persistent ones at the end.

`showDialog` is needed because a persistent object variable without a value asks for its parameters at the start, for example which serial port to use. The standalone host has a small DOM version of the generic dialog.

### 5.2 Widgets

The interfaces are in [registry.ts](../../../packages/dashboard-runtime/registry.ts). A widget is registered with `registerWidget` and gets a `WidgetContext`, with which it watches and assigns properties, sends events and creates its children. The position in lists and grids is added by the view, so the widgets don't need to know about it.

Actions are registered with `registerAction` and object types with `registerObjectType`. The definitions of the actions in the project editor use the same `execute` function. Each definition lists the npm packages it needs in `dependencies`.

A button then looks like this:

```ts
registerWidget({
    type: "ButtonDashboardWidget",
    ownStyle: true,
    create(context) {
        const button = document.createElement("button");
        const text = context.watch("data");
        const enabled = context.watch("enabled");
        // ... click
        context.append(button);
        return {
            update() {
                button.textContent = text.value ?? "";
                button.disabled = enabled.isSet && !enabled.value;
            }
        };
    }
});
```

The view adds the outer element with `eez-widget` and the type class. It also handles position, `visible`, timeline, style classes, conditional styles and the icon of a style, so widgets don't repeat that code.

**Widgets that need Studio.** EEZ Chart, Instrument Terminal, Embedded Dashboard, a container with the docking layout and the widgets from extensions are not in `dashboard-runtime`. When a dashboard runs in Studio, [studio-widget.tsx](../../../packages/project-editor/flow/runtime-viewer/studio-widget.tsx) gives the view a definition for each of them, which shows the React widget inside of the page. The children of a docking container are then also shown by React.

### 5.3 Updates without MobX

The flow and the views have separate loops. The engine gets a tick about every 4 ms, and also as soon as an asynchronous action has ended. The views are updated every 16 ms. The flow must not wait for the views, because each Delay and each answer from a device waits for the next tick.

1. `watch()` adds one entry (flow state, component, property, iterators) to the evaluation list.
2. On each update the engine evaluates the list and returns only the values that changed, as before.
3. The runtime marks the widgets that watch those values and calls `update()` once for each, in the same update.
4. When a widget is hidden, or a page or list item is removed, its entries are removed from the list. Before, the entries stayed until the page was changed, so this also reduces the work in long-running dashboards.

**JSON values changed in place.** In the old runtime JS objects were wrapped with MobX `observable`, so a change inside the object rendered again the widgets that read it. Without MobX the value is the same reference and looks unchanged. Now `operationJsonSet`, the only flow operation that changes an object in place, increases a revision number. An `EvalJSExpr` action can also change an object directly, so it increases the revision after each execution.

The revision only says that some object may be different. The runtime keeps a copy of each watched value that can change in place, and after a new revision compares the value with its copy. Only the widgets whose values are really different are updated. Without this, each `EvalJSExpr` would create all the tables again, and the user would lose the selection and the cell being edited.

### 5.4 Flow states and pages

The runtime needs a small parser for the engine messages that `WasmRuntime` already enables without the debugger: state changed, flow state created, destroyed, timeline and error, page changed, and component execution state. It keeps a table of flow states by index, with the parent flow state and parent component. A user widget finds its flow state through this table. Its page is removed before the properties are evaluated, because the engine must not be called for a flow state that no longer exists.

In Studio the same messages are also given to the existing debugger through `onEngineMessages`. The debugger panels stay in React. In the Debug mode the pages are also rendered by React, because the debugger draws the selection and the flow over them. The widgets in these pages are from the runtime (section 5.7).

### 5.5 Input fields

`TextInput` and `NumberInput` keep the text being typed separately from the value of the flow. This behavior must be copied exactly: `ON_INPUT` on each change, `ON_CHANGE` on Enter and on blur, and the flow value wins when it changes.

### 5.6 Intentional differences

| Case | Old runtime | New runtime |
| --- | --- | --- |
| The user leaves a Text Input without typing | `ON_CHANGE` with an empty value | `ON_CHANGE` with the text shown in the field |
| A Slider is moved fast | `ON_CHANGE` with the first value in each 20 ms | `ON_CHANGE` with the last one, the same as in the variable |
| The user changes a Dropdown without `Data` | The flow stops with an error | Only `ON_CHANGE` is sent |
| Select in the RTL direction, with a child smaller than the Select | The child is not mirrored | Mirrored, as in the other containers |
| The flow is stopped by an error | Some widgets show their default values | The last values stay |
| JSON Parse saved under its older type name (`JSONParseActionComponent`) | "Unknown component" | Works |
| `event.checked` in the `ON_CHANGE` event of a Radio | Not set | Set |
| Tabulator with saved column widths | The table is created twice at the start, the second time with the saved widths | Created once. With the `fitColumns` layout the columns fill the table |
| Number in a Gauge | Can stay smaller after a long value was shown | Fits the current value |
| Inputs in a List after a change of the page | They take the focus from each other, each sends `ON_CHANGE` | They don't take the focus, the same as the inputs outside of the lists |

### 5.7 Widgets in pages rendered by React

React still renders the pages in three places: the page editor, the Debug mode and the containers with the docking layout. A page there can also have action components, connection lines and the selection.

The widget classes in the project editor extend `RuntimeWidget` ([runtime-widget.tsx](../../../packages/project-editor/flow/components/widgets/dashboard/runtime-widget.tsx)), which has no code to draw a particular widget. It creates the widget of the runtime in the element of the component and gives it another implementation of `WidgetContext`:

| | Run mode | Debug mode, docking layout | Page editor |
| --- | --- | --- | --- |
| Pages and containers | runtime | React | React |
| Other widgets | runtime | runtime, through `RuntimeWidget` | runtime, through `RuntimeWidget` |
| Values of the properties | `watch` in the view | the values that the debugger already had, observed by MobX | constant expressions, or what the widget class returns from `getEditorValue` |
| Events, assignments | engine | engine | ignored |

- When a property that the widget reads only at the start is changed in the editor, the widget is created again. The other changes only update it.
- After an error the engine is stopped. The widgets then show the last values and no longer call the engine.
- The containers (Container, List, Grid, Select, User Widget) are small and depend on the way the page is rendered, so they have both implementations. The widgets that need Studio have only the one in React.

## 6. CSS

- **Studio makes the CSS from the style properties** ([dashboard-css.ts](../../../packages/project-editor/features/style/dashboard-css.ts)), the same for the editor and for the build. The app gets plain CSS, as a list of rules for each theme. An invalid rule is skipped and doesn't affect the others.
- **One class for each style.** It also has the properties of the parent styles. A style without any property has no class.
- **Specificity**: the class is repeated 4 times, so that a style has priority over the default CSS of the widget and over Bootstrap. Each state adds 2, in the order of their priority, and a conditional style adds 1.
- **Default widget CSS** is moved from `project-editor.less` to `styles/widgets.css` in the runtime, and Studio imports it from there. `styles/app.css` repeats the general rules of Studio that change how a page looks, such as the colors of Bootstrap.
- **Icon fonts**: Font Awesome is in Studio's stylesheets and projects depend on it. It is copied into the app only if used.

## 7. Style properties instead of custom CSS

### 7.1 What custom CSS is used for

I checked 34 different dashboard projects: the Uvitron app and those in the example, template, test and extension folders. 18 of them use custom CSS, in 198 styles.

| Used for | Found | Property before |
| --- | --- | --- |
| Icon in front of the text (`&:before` with `content`) | 123 of 198 styles have nothing else. All in the Uvitron project | none |
| Hover | 13 projects | none |
| Pressed (`:active`) | up to 10 projects | color and background only, old style |
| `background-color`, `border`, `box-shadow` | 15, 11 and 10 projects | exist, but not for hover |
| `transform` | 10 projects | none |
| `overflow-x`, `overflow-y` | 4 projects | none |
| `white-space`, `text-transform`, `text-decoration`, `cursor` | 1-3 projects | none |
| Border on one side | 2 projects | none |
| Slider track and thumb, number input arrows | 1 project | none |
| Own animation | 1 project | `blink`, fixed at 1 s |

Two things follow. **Icons and states cover most of it**, and the remaining list is short. The sample is small and one project dominates it, so other users' projects can have CSS that is not in this list.

### 7.2 The properties

They are defined in [dashboard-style.tsx](../../../packages/project-editor/features/style/dashboard-style.tsx), the class of the styles in dashboard projects. EEZ-GUI projects keep their own class.

**States.** Hover, pressed, focused, disabled and checked. Each state can change any property below.

- **Every dashboard style can have states**, a project style and also a widget's own style. EEZ-GUI projects are different: there a state is a separate project style that uses its base style.
- **They are saved inside the style**, in a list `states`. Each item has the name of the state and only the properties it changes. The items are objects like the style itself, so references to colors and bitmaps, undo and checks work the same way.
- **A state has priority over the normal look**, also when the state comes from the base style and the normal look from the widget. If more states are active, the order is checked, hover, focused, pressed, disabled, and the last one wins. For the same state, the widget's own value wins over its base style.
- **Editor**: the state is selected above the style properties. A property that the state doesn't change shows the inherited value. The page editor and the preview of a project style show the selected state.
- **Old properties**: `activeColor`, `activeBackgroundColor`, `focusColor` and `focusBackgroundColor` are now states of the same style. `disabledStyle` stays.

| Group | Properties |
| --- | --- |
| **Text** | Font properties, color, alignment, letter and word spacing, line height, transform, decoration, shadow, white space, ellipsis, direction |
| **Icon** | Icon (a character of the icon font, a bitmap or an expression), position (left, right, top, bottom), size, width, margin for each side, color, font, weight |
| **Background** | Color, gradient, image, image size, position and repeat |
| **Border** | Size, style and color for each side; radius for each corner; box shadow; focus ring |
| **Layout** | Padding and margin for each side, overflow X and Y. Only for the parts: width, height, image fit |
| **Effects** | Opacity, move X and Y, scale, rotate, mouse cursor, text selection, ignore the mouse |
| **Animation** | Transition time; blink with period and steepness, pulse, rotate |

A text or box shadow is saved as one text in the CSS format, because there can be more than one. The editor shows the values of each shadow separately.

**Parts.** Some widgets consist of several elements, which one style cannot describe. They have named parts, each with its own style. A part is a style property of the widget, as `disabledStyle` is, so it can also have states. It is saved only if something is changed. A part has a size too, for example the thumb of a slider:

| Widget | Parts |
| --- | --- |
| Slider | track, filled track, thumb |
| Progress | track, bar |
| Checkbox, Radio | control, mark, label |
| Switch | control, mark |
| Dropdown | field, arrow |
| Text Input | field, placeholder |
| Number Input | arrows |
| Bitmap | image |
| Tabulator | header, row, alternate row, selected row, cell |
| Terminal | text, background, cursor |
| Spinner | ring, moving part |

The runtime lists the parts of each widget with their selectors, the selectors of their states and the properties they can have ([style-targets.ts](../../../packages/dashboard-runtime/style-targets.ts)). Studio makes the CSS from that, so a project doesn't depend on the HTML of the widgets. An arrow of a dropdown, the arrows of a number input, and the control of a checkbox or a radio button are drawn by the browser. When their part has a style, they are drawn by the runtime.

**Conditional styles** have priority over the widget's own style, as dynamic CSS had. Before it was the opposite, so a conditional style couldn't change a property that the widget sets itself. In the checked projects only 4 widgets had conditional styles, and none of them looks different.

### 7.3 Custom CSS is removed

The properties `css` and `dynamicCSS` no longer exist. A project that has them is converted automatically when it is loaded, and the user is informed.

**Conversion** ([css-converter.ts](../../../packages/project-editor/features/style/css-converter.ts))

- It is done on the JSON of the project before the objects are created. So it also works for imported projects and for dashboards in instrument extensions. A style pasted from an older Studio is converted too.
- The CSS of a style becomes properties and states of the same style, or styles of the parts of the widget. The four old color properties become states.
- An SVG image in the CSS becomes a bitmap of the project.
- Dynamic CSS of the form `condition ? "css" : "css"` becomes a conditional style, for which a project style is added. If it selects an icon, it becomes the expression of the icon.
- CSS that is not valid or had no effect, such as an unknown property, is dropped.
- The file is not changed until the user saves the project. The project is marked as modified.

**Informing the user**

- When the project is opened in the editor, a message tells how many styles were converted, and that an older Studio will not show them after the project is saved.
- The message opens a list with the CSS before and the properties after for each style. What could not be converted, or was dropped, is at the top.
- CSS that could not be converted has no effect any more, but its text is not lost. It stays in the style, and Checks shows a warning until the user deletes the text.
- There is no message for a project that is only run or imported, because its file is not saved.

**Result.** I converted 43 dashboard projects: the ones from section 7.1 and copies or variants of some of them. 28 of them had styles to convert, 402 in total. The old and the new build were then compared:

- **CSS that is left**: only 2 styles have some, `z-index` in `ulx3s_ate` and an own animation in the Uvitron app.
- **Look**: position, size and all the relevant computed styles of the elements on 158 pages, also when hovered, pressed, focused and disabled. Except the differences below, only `z-index` in `ulx3s_ate` is different, and there it has no visible effect.
- **Running**: the projects were run in both builds, except the two biggest. The pages are the same, except for animations and random content.
- **Exported Uvitron app**: run with the simulators of both devices. The screenshots are the same.

**Known differences**

- In the Uvitron projects, `small_icon_button` and `small_button_svg` had a pressed look also while disabled. Because of the order of the states they no longer have it.
- An own `@keyframes blinker` changed the timing of the blinking. The text "in Progress" in the Uvitron projects has it, and it is reported as not converted. The period and the steepness of the blinking are now properties.
- Not supported: `z-index`, media queries, repeating gradients, a second icon in the same widget, and a scale before a move in the same `transform`.

## 8. Unsupported features

The runtime registers what it supports. Studio registers additional widgets, actions and object types on top of it. The export compares `requires` with the runtime's own list, so there is no separate list of unsupported features to maintain.

| Feature | Reason | Later |
| --- | --- | --- |
| SCPI, Instrument Read and Write, Connect, Select and the other instrument actions | Need the instrument database and drivers | no |
| `object:Instrument` variables | same | no |
| Instrument Terminal | same | no |
| EEZ Chart | Built on the instrument waveform code | maybe |
| Docking layout | Uses `flexlayout-react` | maybe |
| Embedded Dashboard | Needs several compiled dashboards in one app | yes |
| Flow extensions | Need the extension and its npm packages | yes |

Messages:

- **On export**: an error for each such component, linked to it in the project, for example *"SCPI is not available in standalone applications"*. Nothing is exported if there are errors.
- **While editing**: a new project setting, *Build, Standalone application*, shows the same messages in Checks and marks these components in the palette. Without the setting nothing changes for dashboards that run in Studio.

Python scripts are supported, but need Python on the user's computer. The export shows a warning.

## 9. Exported project

The command is *File, Export Standalone Application*. The first time it asks for the folder and turns on the *Standalone application* setting. The toolbar then has the *Export* button instead of *Build*.

```
my-dashboard/
    package.json            created once, then only the settings entered in the project and the npm packages of the dashboard are updated
    electron-builder.yml    created once, then only appId and copyright are updated
    icon.png                created once, from the icon of the project or of Studio
    src/                    created once, for the user's own code
        main.js
        index.html
    generated/              replaced at each export, never edit
        runtime/            dashboard runtime, eez_runtime.wasm and CSS
        dashboard/          app.json, dashboard.json, assets, bitmaps, fonts
        styles.css
        LICENSES.txt
```

Then `npm install`, `npm start` to run it and `npm run dist` to make the installer.

- **Dependencies** come from `requires`: for example Modbus adds `jsmodbus`, and SerialConnection adds `serialport`. Each dashboard also needs `tslib` and `fast-deep-equal`. Their names are listed in `eezStudio.dependencies` in `package.json`, so the export can remove them later without touching the packages added by the user.
- **The export folder** can have other files, so it can also be the folder of the project file. electron-builder packs only `src/`, `generated/`, the icon and the npm packages. The first export is refused if `package.json`, `generated/`, `src/main.js`, `src/index.html` or `electron-builder.yml` already exists, because `generated/` is deleted at each export and the others would be used as they are.
- **Project settings**: export folder, application ID, version, copyright, window size, full screen and single instance are in the Build settings. Title, icon, author and description already exist in the General settings. If a setting is not entered, the value in `package.json` stays.
- **Settings and persistent variables** are saved in `settings.json` in Electron's `userData` folder, in the same format as in Studio. The position of the window is in `window-state.json`.
- **End of the flow**: the End action closes the app. An error is shown over the page, with a Restart button.
- **Node access in the renderer** stays enabled, because actions use files, sockets and processes directly, as in Studio. The app must therefore load only its own pages, and external links open in the browser.
- **Size**: Electron itself remains. For the Uvitron dashboard on Windows:

| | Current app | Exported app |
| --- | --- | --- |
| `app.asar` | about 100 MB | 18 MB |
| Unpacked | 479 MB | 366 MB |

## 10. License

New code in `dashboard-runtime` is MIT. Code moved from Studio is now GPL-3.0, so its authors must agree to the change.

In `flow`, `build` and `features/style`, git history has 11 commits from three other people. From their titles and files, they are LVGL or C++ code that will not be moved, merges, or very small fixes, so I don't expect a problem there. If other files are moved, for example from `eez-studio-shared`, check their history first.

The code moved in step 1 was written only by Martin Vladic. The easing functions in `eez-studio-shared` look like those from easings.net, which are GPL-3.0, so the runtime has its own.

The actions moved in step 3 were also written by Martin Vladic. There are two exceptions with third-party code:

- **UDP** is based on the UDP node of Node-RED (Apache-2.0). The notice is in the file, in `THIRD-PARTY.md` and `LICENSE-APACHE.TXT`, and the export must copy them.
- **Regexp on a stream** used a class based on the npm package `stream-snitch`, which has no license in its metadata. The class is written again.

`qrcodegen.ts` is third-party code; keep its own license notice.

The WASM engine and its glue code (`eez_runtime.wasm`, `eez_runtime.js`) are also MIT.

## 11. Steps

Each step left Studio working. The new runtime was behind an option until step 5, when it became the default. The option and the old runtime were removed in step 6.

| Step | Content | Done when |
| --- | --- | --- |
| 1. Core (done) | Build `dashboard.json`; engine, view, host; Text, Rectangle, Button, TextInput, Container | A small project runs in Studio with the new runtime |
| 2. Uvitron widgets (done) | List, Grid, Select, UserWidget, NumberInput, Dropdown, Checkbox, Switch, Slider, Progress, Bitmap, Markdown, Line Chart, Plotly | Uvitron pages look the same in both renderers |
| 3. Uvitron actions (done) | JS actions, Modbus, Serial, TCP; dialogs; persistent variables | Uvitron runs in Studio with the new runtime, connected to a device. Checked with a simulated device (Modbus TCP) and a simulated serial port, not yet with a real one |
| 4. Export (done) | Export command, checks, Electron project, default widget CSS, keyboard events of the page | Uvitron app is built from the export and replaces the current one. Built and checked with a simulated device. The current app is not replaced yet |
| 5. The rest (done) | Remaining widgets; instrument dashboards; new runtime becomes the default for running dashboards | All 34 checked projects run. Checked with 42 projects, and the instrument dashboards with a simulated instrument |
| 6. Editor (done) | React widgets in the editor become wrappers around the runtime's widgets; old `render()` code removed | One implementation of each widget. Checked with the pages of 42 projects in the editor, before and after |

All actions except the instrument ones were moved in step 3, because they are independent of the widgets. The instrument actions stay in the project editor, and the runtime executes them through `getClassByName` of the host.

**Comparison test.** From step 1, each project was opened in both renderers with the same variable values, and the HTML structure, the position and the computed style of each element were compared. This was the main protection for users' custom CSS.

The style properties in section 7 are independent of these steps. They were checked with the same kind of test, before and after the conversion.

## 12. Risks

| Risk | Response |
| --- | --- |
| Projects of other users have CSS that can't be converted (section 7.3) | Most of the checked styles are in two projects, so little is known about others. The text of such CSS stays in the project and Checks shows it, so that users can report it |
| A JSON change does not update the widget | JSON revision number; test with Plotly and Tabulator |
| The containers have two implementations (section 5.7) | A change must be made in both; compare the Run and the Debug mode |
| Input fields behave differently (focus, cursor, typing) | The behavior is copied; test by hand |
| A moved action works differently | The functions were moved with as few changes as possible; tested in groups against the old ones |
