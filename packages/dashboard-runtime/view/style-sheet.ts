import type { CompiledDashboard, CompiledTheme } from "../compiled-dashboard";

// CSS of the selected theme. It is in the document while there is a view.
export class StyleSheet {
    theme: CompiledTheme;

    private element: HTMLStyleElement | undefined;
    private numUsers = 0;

    constructor(private dashboard: CompiledDashboard) {
        this.theme = dashboard.themes[0];
    }

    setTheme(themeName: string) {
        const { themes } = this.dashboard;
        this.theme =
            themes.find(theme => theme.name == themeName) ?? themes[0];
        if (this.element) {
            this.insertRules(this.element);
        }
    }

    acquire() {
        this.numUsers++;
        if (!this.element) {
            this.element = document.createElement("style");
            document.head.appendChild(this.element);
            this.insertRules(this.element);
        }
    }

    release() {
        this.numUsers--;
        if (this.numUsers == 0) {
            this.element?.remove();
            this.element = undefined;
        }
    }

    private insertRules(element: HTMLStyleElement) {
        element.textContent = "";
        const sheet = element.sheet!;
        // One by one, so an error in one style has no effect on the others. Some
        // values in the styles are any text that the user entered.
        for (const rule of this.theme.cssRules) {
            try {
                sheet.insertRule(rule, sheet.cssRules.length);
            } catch (err) {
                console.warn("Invalid CSS rule", rule);
            }
        }
    }
}
