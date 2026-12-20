import type { Page } from "project-editor/features/page/page";
import { getParent } from "project-editor/core/object";
import {
    getScrollContentSize,
    isListItem,
    isSelectChild,
    type Widget
} from "project-editor/flow/component";
import type { Assets, DataBuffer } from "project-editor/build/assets";
import { ProjectEditor } from "project-editor/project-editor-interface";

export function buildWidget(
    object: Widget | Page,
    assets: Assets,
    dataBuffer: DataBuffer
) {
    // type
    dataBuffer.writeUint16(object.getWidgetType());

    // the widget starts with its type (not a dry run in a DummyDataBuffer)
    if (assets.editorBuild?.widgetOffsets && dataBuffer == assets.dataBuffer) {
        assets.editorBuild.widgetOffsets.set(
            dataBuffer.currentOffset - 2,
            object
        );
    }

    // data
    let data = 0;
    if (object instanceof ProjectEditor.WidgetClass) {
        data = assets.getWidgetDataItemIndex(object, "data");
    }
    dataBuffer.writeInt16(data);

    // visible
    let visible = 0;
    if (object instanceof ProjectEditor.WidgetClass) {
        visible = assets.getWidgetDataItemIndex(object, "visible");
    }
    dataBuffer.writeInt16(visible);

    // action
    let action: number = 0;
    if (object instanceof ProjectEditor.WidgetClass) {
        action = assets.getWidgetActionIndex(object, "action");
    }
    dataBuffer.writeInt16(action);

    // x
    dataBuffer.writeInt16(object.left || 0);

    // y
    dataBuffer.writeInt16(object.top || 0);

    // width, height: the item widget of a List with "Single item" is as big
    // as the content box of the List (its own size can be from another
    // style of the List)
    let width = object.width || 0;
    let height = object.height || 0;
    if (isListItem(object)) {
        const list = getParent(object);
        if (
            list instanceof ProjectEditor.ListWidgetClass &&
            list.fitItems == "single"
        ) {
            ({ width, height } = getScrollContentSize(list));
        }
    }
    dataBuffer.writeInt16(width);
    dataBuffer.writeInt16(height);

    // style (a Spacer has none)
    dataBuffer.writeInt16(
        object instanceof ProjectEditor.SpacerWidgetClass
            ? 0
            : assets.getStyleIndex(object, "style")
    );

    // flags
    let flags = 0;
    if (object instanceof ProjectEditor.WidgetClass) {
        if (object.resizing) {
            flags |= object.resizing.pinToEdge;
            // a child of a Select fills the Select also when the Select is
            // drawn in another size (in a row or column): no fixed size
            if (!isSelectChild(object)) {
                flags |= object.resizing.fixSize << 4;
            }
        }
        flags |= object.getLayoutFlags();
    }
    dataBuffer.writeUint16(flags);

    // variant, fixedVariant
    let variant = 0;
    let fixedVariant = 0;
    if (object instanceof ProjectEditor.WidgetClass) {
        [variant, fixedVariant] = assets.getWidgetVariant(object);
    }
    dataBuffer.writeInt16(variant);
    dataBuffer.writeUint16(fixedVariant);

    // timeline
    if (object instanceof ProjectEditor.WidgetClass) {
        dataBuffer.writeArray(object.timeline, keyframe => {
            keyframe.build(dataBuffer);
        });
    } else {
        dataBuffer.writeArray([], keyframe => {});
    }

    // specific
    object.buildFlowWidgetSpecific(assets, dataBuffer);
}
