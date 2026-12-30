# Dashboard runtime

Runs EEZ Studio dashboards without React, MobX and EEZ Studio. The flow is executed by the WASM build of eez-framework, this package shows the pages and the widgets.

EEZ Studio uses it to run the dashboards, and it also shows its widgets in the page editor. It is a part of the exported standalone applications (File, "Export Standalone Application", see `project-editor/build/dashboard-export.ts`).

The export copies this package from the folder `build`. `npm run build` and `npm run watch` also copy the styles and the licenses there. The build task of VS Code runs only `tsc`, so run `npx gulp debug` after these files are changed.

License: MIT, see LICENSE.TXT. Code from other projects is listed in THIRD-PARTY.md. The rest of EEZ Studio has a different license, so don't copy code from the other packages without checking who wrote it.

## Content

| | |
| --- | --- |
| `compiled-dashboard.ts` | Format of the compiled user interface, made by `project-editor/build/dashboard.ts` |
| `runtime.ts` | `DashboardRuntime`: starts the engine, main loop, updates of the views |
| `host.ts` | What the runtime needs from Studio or from the standalone application |
| `registry.ts` | Registration of the widgets, actions and object types, and their interfaces |
| `engine/` | Functions called by the engine, values, evaluation of the properties, messages of the engine |
| `view/` | Pages, position and size, timeline, CSS, watched properties |
| `widgets/` | One file for each widget |
| `actions/` | One file for each action, or for a group of actions that belong together |
| `object-types/` | Types of the variables with an object: SerialConnection, TCPSocket, MQTTConnection |
| `electron/` | The standalone application: main process, page, dialogs, settings. Studio doesn't use it |
| `styles/` | `widgets.css`: default styles of the widgets, also used by Studio. `app.css`: only for the standalone application, the rest of the Studio styles that change how a page looks |
| `licenses/` | Licenses of the parts of the exported application that are not npm packages |

## Rules

1. Only relative imports. Nothing is imported from the other packages, Studio imports from this one. Check it with `npx tsc -p packages/dashboard-runtime`, which doesn't see the other packages.
2. A large library is loaded with `require` when it is used for the first time, only in the file that needs it. It is also listed in `dependencies` of the widget, action or object type. If the library has its own CSS, list the file in `styleSheets` of the widget. The export adds it to the application, and in Studio it must be imported in `eez-studio-ui/_stylesheets/app.less`.
3. The parts of a widget that can have a style are listed in `styles` of its definition, with the selectors of the parts and of their states ([style-targets.ts](style-targets.ts)). Studio makes the CSS from the properties of the styles with these selectors, so they must be changed together with the HTML elements and the class names of the widget.

## New widget

1. Add a file in `widgets/` that calls `registerWidget` and import it in `widgets/index.ts`. `type` is the class name of the widget in Studio. Add the elements of the widget with `context.append(element)`.
2. Get the properties with `context.watch(name)` in `create`. `update` is called after any of them is changed, and once at the start.
3. The properties without an expression must be listed in `staticProperties`.
4. An input calls `context.requestUpdate()` in its event handlers. `update` is then called also when the flow did not accept the new value, and the input shows the value from the flow.
5. A widget with its own state in the flow, such as the points of the line chart, changes it in `execute` and draws it in `executed`. `execute` is called also while the widget is not visible.
6. Remove the listeners added outside of the widget element in `destroy`.
7. In the page editor of Studio the widget is only shown, and `context.isRunning` is false. Don't react to the mouse then. An input asks for the focus with `context.takeFocus` in `mounted`; the view decides which input gets it.

In the project editor the class of the widget extends `RuntimeWidget` (`project-editor/flow/components/widgets/dashboard/runtime-widget.tsx`). It has the properties, the checks and the changes of old projects, but no code that draws the widget. It can override:

- `getConvertedProperties`, for the properties that can't be used as they are in the project (color, bitmap, object)
- `getEditorValue`, for the value of an expression in the page editor, where there is no flow. By default only the constant expressions have a value
- `getEditorExecutionState`, for example the sample points of the line chart

Studio creates the widget again when one of its static or converted properties is changed. After the other changes it calls `update`.

A widget that needs Studio is not registered here. In Studio it is shown by `project-editor/flow/runtime-viewer/studio-widget.tsx`. A dashboard with such a widget can't be exported, the same as a dashboard with an action or an object type that is not registered here.

## New action

1. Call `registerAction` in a file in `actions/` and import the file in `actions/index.ts`. `type` is the class name of the action in Studio.
2. In the project editor use the same function: `execute: getActionExecute("MyAction")`.
3. An action that ends later calls `context.startAsyncExecution()` and uses the context it returns. The result can come after the flow is stopped. The context ignores it then.
4. Dialogs and other things that differ between Studio and the standalone application are in `context.WasmFlowRuntime.services`.
5. Clean up in `onWasmFlowRuntimeTerminate`: end processes, close sockets and ports.

## New object type

1. Call `registerObjectType` in a file in `object-types/` and import the file in `object-types/index.ts`.
2. In the project editor call `registerRuntimeObjectType("MyObject")`.
3. Call `objectCreated(object)` after the object is created. Studio then shows the changes of its status.
