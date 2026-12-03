# DESCRIPTION

This widget is work in progress, it means that you can add it to your project and Studio will generate all the code for its creation, but for anything more than that you should do it in your custom code, for example after `ui_init()` has been called.

[More info](https://docs.lvgl.io/master/widgets/table.html)

# PROPERTIES

## Row count

The number of rows of the table, the row with the header texts included. Default is 4.

## Columns

List of the columns of the table: the table has as many columns as this list has items. Each column has these properties:

-   `Width` – the width of the column in pixels.
-   `Header text` – optional text written into the first row (row 0) of the column, which is usually styled as a header row.

The other cells are set in the custom code.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES [EMPTY]
