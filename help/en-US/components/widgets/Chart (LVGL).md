# DESCRIPTION

Charts are a basic object to visualize data points.

[More info](https://docs.lvgl.io/8.3/widgets/extra/chart.html)

# PROPERTIES

## Series

List of data series of the chart. Each series has these properties:

-   `Name` – optional name of the series, used in the generated source code.
-   `Color` – the color of the series.
-   `Y axis` – the Y axis of the series: `PRIMARY_Y` or `SECONDARY_Y`.
-   `Range min`, `Range max` – optional range of the `Y axis` of the series, both must be set. The series on the same axis share one range.
-   `Preview value` – optional, used only in the editor: the series is drawn as a horizontal line at this value, so the colors and the ranges can be previewed. It is not exported into the generated source code.

The values of the points are not set in the project: the application code sets them with the LVGL chart functions (see _More info_ above).

## Point count

The number of points in each series. Default is 10.

## Horizontal div lines

The number of horizontal division lines drawn in the chart. Default is 3.

## Vertical div lines

The number of vertical division lines drawn in the chart. Default is 5.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _Dashboard Widgets Demo_
