# DESCRIPTION

This Widget plays an animated GIF image using the GIF decoder of the LVGL (`lv_gif`). It is available in all supported LVGL versions.

Add the GIF file to the project as a bitmap and set the bitmap's color format to **RAW**. With the RAW color format the GIF file is put into the build as it is: as a C array when the image export mode is "Source", or as a `.gif` file when the image export mode is "Binary".

The GIF decoder must be enabled in `lv_conf.h`:

```
#define LV_USE_GIF 1
```

When the image export mode is "Binary", a file system driver must also be enabled in `lv_conf.h` (for example `LV_USE_FS_STDIO`).

Each Gif widget needs RAM for the decoded frames, several bytes per pixel of the GIF image.

Use the Gif actions of the LVGL action component to control the animation: _Gif Pause_, _Gif Resume_, _Gif Restart_ and _Gif Set Src_.

In LVGL 9.2.2 the GIF decoder can draw wrong pixels at the end of a frame. This is fixed in LVGL 9.3.0.

[More info](https://docs.lvgl.io/9.2/libs/gif.html)

# PROPERTIES

## Image

The name of the bitmap with the GIF file. The bitmap must have the RAW color format.

## Repeat infinite

If enabled then the GIF animation is repeated forever. This setting replaces the loop count saved in the GIF file.

## Repeat count

If "Repeat infinite" is disabled then use this property to set how many times the GIF animation is played.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _Animated GIF_
