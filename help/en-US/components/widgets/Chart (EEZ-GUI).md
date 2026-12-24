# DESCRIPTION

`Chart` Widget draws the fields of a BB3 module as lines. It exists only in the BB3 module projects. What it shows depends on `Horizontal axis`:

-   `Time` – the values of the sampled fields (a variable with `Sampled` turned on in its _BB3 Module Field_ section) and of the products of two sampled fields (`Product`, e.g. the power) over the time. BB3+ keeps a history of these fields at the YT rate of the slot, and each pixel column of the Widget shows one value of it, so the Widget shows as many values as it is wide. A value is made of all the readings in its time: the line is their average, and the lighter band behind it goes from the lowest to the highest reading, so a short peak still shows.
-   `Divisions` – the screen of an oscilloscope: the traces of the trace fields. A trace field is a BB3 module field of the type `uint32` with `Trace` turned on. The module captures a waveform, reduces it to the points of the field (`Trace points`) and sends the traces of all its trace fields together, as one capture. BB3+ keeps the last complete capture and the Widget draws it. The value of a trace field is the number of the capture BB3+ shows. A trace point is the min and the max of what it covers, in divisions from the middle of the Widget, up is positive. The first point is at the left edge and the last point at the right edge.

The background color of the style is the background of the Widget, the border color of the style is the grid, and the font of the style is the font of the marker labels. A label is drawn in the background color, on the color of its marker.

# PROPERTIES

## Data [EMPTY]


## Horizontal axis

`Time` or `Divisions`, see the description.

## Mode (0 - scroll, 1 - scan)

Only for the time axis, an expression that defines how the chart moves:

-   `0` – scroll: the newest value is at the right edge of the Widget, and the chart moves left when a new value comes.
-   `1` – scan: the values are drawn from left to right, and at the right edge the drawing starts again at the left edge, over the old values. A vertical line in the color of the style marks where the next value will be drawn, and a few columns after it are cleared.

## Horizontal divisions

The number of divisions of the grid across the Widget, at most 50. With the time axis it can be 0: the Widget has no grid.

## Vertical divisions

The number of divisions of the grid down the Widget, at most 50. With the time axis it can be 0: the Widget has no grid.

The grid has a dot at each fifth of a division. The middle lines have ticks at the fifths of a division.

## Traces

List of the traces (lines). At most 8 traces are drawn. Each trace has these properties:

-   `BB3+ module field` – a sampled field or a product of two of them (time axis), or a trace field (divisions).
-   `Bit` – optional, 0 - 7, only for the time axis: for an integer field (a field of bits), the trace shows only this bit, as a digital trace in a lane of its own. The lanes of the bit traces share the height of the Widget.
-   `Color` – the color of the trace. If empty, the color of the field is used (the `Color` of the BB3 module field).
-   `Min`, `Max` – expressions, only for the time axis: the values at the bottom and at the top of the Widget. A bit trace doesn't use them.
-   `Visible` – an expression: if false, the trace is not drawn, e.g. `ch[1].enabled`.

## Markers

List of the marks at the edges of the Widget, e.g. the 0 V level of a channel, the trigger level or the trigger point. At most 16 markers are drawn. Their positions are in divisions, so the horizontal and the vertical divisions must be set. Each marker has these properties:

-   `Side` – the edge: `Left` or `Right` for a level, `Top` or `Bottom` for a time.
-   `Position` – an expression: divisions up from the middle (`Left`, `Right`) or right from the middle (`Top`, `Bottom`). A position beyond the edge of the Widget is drawn at the edge, pointing out of it.
-   `Color` – the color of the marker.
-   `Label` – a short text in the marker, e.g. `1` for channel 1 or `T` for the trigger.
-   `Line across the chart` – a dashed line in the color of the marker across the Widget, at the position.
-   `Visible` – an expression: if false, the marker is not drawn.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES [EMPTY]
