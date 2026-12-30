import { registerWidget } from "../registry";
import {
    FIELD_TARGET,
    getSvgUrl,
    INPUT_PARENT_STATES,
    INPUT_STATES
} from "../style-targets";
import { DROP_DOWN_LIST_CHANGE_EVENT } from "./events";
import { isEnabled, setClassNames } from "./helpers";

registerWidget({
    type: "DropDownListDashboardWidget",
    styles: {
        style: { states: INPUT_PARENT_STATES },
        fieldStyle: FIELD_TARGET,
        arrowStyle: {
            states: INPUT_STATES,
            properties: ["color", "width"],
            // instead of the arrow drawn by the browser
            getCSS: ({ color, width }) => ({
                appearance: "none",
                "background-image": getSvgUrl(
                    "0 0 16 16",
                    `<path fill='none' stroke='${
                        color ?? "black"
                    }' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='m3 5.5 5 5 5-5'/>`
                ),
                "background-repeat": "no-repeat",
                "background-position": "right 8px center",
                "background-size": width ?? "12px"
            })
        }
    },

    create(context) {
        const select = document.createElement("select");
        context.append(select);

        const data = context.watch("data");
        const options = context.watch("options");
        const enabled = context.watch("enabled");

        let shownOptions: string[] = [];

        // not changed without a need, because that closes the open list
        const setOptions = (newOptions: string[]) => {
            if (
                newOptions.length == shownOptions.length &&
                newOptions.every((option, i) => option == shownOptions[i])
            ) {
                return;
            }
            shownOptions = newOptions;
            select.replaceChildren(
                ...newOptions.map(option => new Option(option, option))
            );
        };

        select.addEventListener("change", () => {
            const { selectedIndex } = select;
            if (data.isSet) {
                context.assign("data", selectedIndex);
            }
            context.emit("ON_CHANGE", DROP_DOWN_LIST_CHANGE_EVENT, {
                selectedIndex
            });
            context.requestUpdate();
        });

        return {
            update() {
                setClassNames(
                    select,
                    context.getStyleClassName("fieldStyle"),
                    context.getStyleClassName("arrowStyle")
                );

                const values: any[] = Array.isArray(options.value)
                    ? options.value
                    : [];

                setOptions(values.filter(value => typeof value == "string"));

                const selectedIndex = Math.max(
                    shownOptions.indexOf(values[data.value]),
                    0
                );
                if (select.selectedIndex != selectedIndex) {
                    select.selectedIndex = selectedIndex;
                }

                select.disabled = !isEnabled(enabled);
            }
        };
    }
});
