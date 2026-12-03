# DESCRIPTION

`Checkbox` Widget is used when we want a turn ON or turn OFF option.

[More info](https://docs.lvgl.io/8.3/widgets/core/checkbox.html)

# PROPERTIES

## Text

Label displayed next to the checkbox.

## Text type

Here we can choose whether the `Text` property will be calculated from the Expression.

## Use static text

This property is shown only when `Text type` is `Literal`. If checked (default), the generated source code sets the text with `lv_checkbox_set_text_static`: LVGL uses the text where it is in the program memory instead of making a copy of it in RAM. Uncheck it when LVGL has to process the text, e.g. when `LV_USE_ARABIC_PERSIAN_CHARS` is enabled in `lv_conf.h`, because Arabic and Persian characters are processed only in a copied text.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _Dashboard Widgets Demo_
