import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./native.ts";

interface LivingoWidgetPlugin {
  update(options: { streak: string; turn: string; deadline: number }): Promise<void>;
}

const widget = registerPlugin<LivingoWidgetPlugin>("LivingoWidget");

export async function updateHomeWidget(options: { streak: string; turn: string; deadline: number }): Promise<void> {
  if (!isNativeApp()) return;
  await widget.update(options);
}
