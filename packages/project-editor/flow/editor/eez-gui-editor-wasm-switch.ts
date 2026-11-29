import type { Project } from "project-editor/project/project";

// The page editor of the EEZ-GUI projects, with and without flow support,
// draws the pages with the framework WASM (see eez-gui-editor-page.tsx). The
// editor build of a project without flow evaluates the widget properties in
// the flows of its pages (see Assets.getWidgetDataItemIndex).
export function isEezGuiEditorWasmProject(project: Project) {
    const traits = project.projectTypeTraits;
    return traits.isFirmware && !traits.isEezGuiLite && !traits.isLVGL;
}
