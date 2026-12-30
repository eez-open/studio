import { getPropertyValueKey, SavedValue } from "../engine/evaluator";
import type { FlowState } from "../engine/messages";
import { getJSObjectsRevision } from "../engine/values";
import type { IPropertyWatch } from "../registry";
import type { DashboardRuntime } from "../runtime";
import type { ValueWithType } from "../types";

////////////////////////////////////////////////////////////////////////////////

export interface WatchOwner {
    readonly isDestroyed: boolean;
    onWatchChanged(): void;
}

class PropertyWatch implements IPropertyWatch {
    readonly isSet = true;

    constructor(
        private runtime: DashboardRuntime,
        private flowState: FlowState,
        private componentIndex: number,
        private propertyIndex: number,
        private iterators: number[]
    ) {
        this.savedValue = new SavedValue(this.evaluateWithType());
    }

    private savedValue: SavedValue;

    version = 0;

    get value() {
        return this.savedValue.valueWithType.value;
    }

    get valueType() {
        return this.savedValue.valueWithType.valueType;
    }

    addTo(values: Map<string, ValueWithType>) {
        values.set(
            getPropertyValueKey(
                this.flowState.index,
                this.componentIndex,
                this.propertyIndex,
                this.iterators
            ),
            this.savedValue.valueWithType
        );
    }

    evaluate() {
        return this.runtime.isActive(this.flowState)
            ? this.evaluateWithType().value
            : this.value;
    }

    // returns true if the value is changed
    refresh(jsObjectsChanged: boolean) {
        const valueWithType = this.evaluateWithType();
        if (this.savedValue.isEqual(valueWithType, jsObjectsChanged)) {
            return false;
        }
        this.savedValue = new SavedValue(valueWithType);
        this.version++;
        return true;
    }

    private evaluateWithType() {
        return this.runtime.evaluator.evalProperty(
            this.flowState.index,
            this.componentIndex,
            this.propertyIndex,
            this.iterators
        );
    }
}

export const EMPTY_WATCH: IPropertyWatch = {
    isSet: false,
    value: undefined,
    valueType: "undefined",
    version: 0,
    evaluate: () => undefined
};

////////////////////////////////////////////////////////////////////////////////

// all the properties used by the view
export class WatchList {
    private watches = new Map<WatchOwner, PropertyWatch[]>();

    private requestedUpdates = new Set<WatchOwner>();

    private jsObjectsRevision: number;

    constructor(private runtime: DashboardRuntime) {
        this.jsObjectsRevision = this.getJSObjectsRevision();
    }

    add(
        flowState: FlowState,
        componentIndex: number,
        propertyIndex: number,
        iterators: number[],
        owner: WatchOwner
    ): IPropertyWatch {
        const watch = new PropertyWatch(
            this.runtime,
            flowState,
            componentIndex,
            propertyIndex,
            iterators
        );

        const ownerWatches = this.watches.get(owner);
        if (ownerWatches) {
            ownerWatches.push(watch);
        } else {
            this.watches.set(owner, [watch]);
        }

        return watch;
    }

    addValuesTo(values: Map<string, ValueWithType>) {
        for (const watches of this.watches.values()) {
            for (const watch of watches) {
                watch.addTo(values);
            }
        }
    }

    removeOwner(owner: WatchOwner) {
        this.watches.delete(owner);
        this.requestedUpdates.delete(owner);
    }

    // the owner is called in the next update also if there is no change
    requestUpdate(owner: WatchOwner) {
        this.requestedUpdates.add(owner);
    }

    update() {
        const jsObjectsRevision = this.getJSObjectsRevision();
        const jsObjectsChanged = jsObjectsRevision != this.jsObjectsRevision;
        this.jsObjectsRevision = jsObjectsRevision;

        // all the values are from the same moment
        const changedOwners = this.requestedUpdates;
        this.requestedUpdates = new Set();
        for (const [owner, watches] of this.watches) {
            let isChanged = false;
            for (const watch of watches) {
                if (watch.refresh(jsObjectsChanged)) {
                    isChanged = true;
                }
            }
            if (isChanged) {
                changedOwners.add(owner);
            }
        }

        for (const owner of changedOwners) {
            // can be destroyed by the change of its parent
            if (!owner.isDestroyed) {
                try {
                    owner.onWatchChanged();
                } catch (err) {
                    // must not stop the update of the others
                    console.error(err);
                }
            }
        }
    }

    private getJSObjectsRevision() {
        return getJSObjectsRevision(this.runtime.wasm.wasmModuleId);
    }
}
