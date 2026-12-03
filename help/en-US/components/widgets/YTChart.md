# DESCRIPTION

`YTChart` Widget draws the history of sampled BB3 module fields as a graph of the value over time. It exists only in the BB3 module projects.

BB3+ records a history of every sampled field of the module (a variable with `Sampled` turned on in its _BB3 Module Field_ section) at the YT rate of the slot. Each pixel column of the Widget shows one value of that history, so the Widget shows as many values as it is wide. The background of the graph is drawn in the background color of the `Default style`.

# PROPERTIES

## Data [EMPTY]


## Traces

List of the traces (lines) of the graph. At most 8 traces are drawn. Each trace has these properties:

-   `Type` – `Sampled field` for the history of one field, or `Product of two sampled fields` for the product of the histories of two fields (e.g. the power from the voltage and the current).
-   `BB3 module field` – the sampled field.
-   `Second BB3 module field` – the second field of the product.
-   `Bit` – optional, 0 - 7: for an integer field (a field of bits), the trace shows only this bit, as a digital trace in a lane of its own. The lanes of the bit traces share the height of the Widget.
-   `Color` – the color of the trace. If empty, the color of the field is used (the `Color` of the BB3 module field). A product trace must have its own color.
-   `Min`, `Max` – expressions: the values at the bottom and at the top of the Widget. A bit trace doesn't use them.
-   `Visible` – an expression: if false, the trace is not drawn.

## Mode (0 - scroll, 1 - scan)

An expression that defines how the graph moves:

-   `0` – scroll: the newest value is at the right edge of the Widget, and the graph moves left when a new value comes.
-   `1` – scan: the values are drawn from left to right, and at the right edge the drawing starts again at the left edge, over the old values. A vertical line in the color of the `Default style` marks where the next value will be drawn, and a few columns after it are cleared.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES [EMPTY]
