import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "dpi", "label": "打印头分辨率", "type": "number", "unit": "DPI", "min": 72, "max": 1200, "step": 1},
  {"key": "element", "label": "最小窄元素尺寸", "type": "number", "unit": "mm", "min": 0.05, "max": 3, "step": 0.01},
  {"key": "margin", "label": "额外单边定位留边", "type": "number", "unit": "mm", "min": 0, "max": 10, "step": 0.1},
]

export const scenarios: Scenario[] = [
  {"name": "300 DPI 标准版", "description": "按 300 DPI 工位制版，窄元素至少为 0.20 mm。", "values": {"dpi": 300, "element": 0.2, "margin": 0}},
  {"name": "203 DPI 台式机", "description": "换到 203 DPI，按 0.26 mm 窄元素门槛重排。", "values": {"dpi": 203, "element": 0.26, "margin": 0}},
  {"name": "胶边加宽预案", "description": "仍用 300 DPI 工位，两边各加 7 mm 走纸余量。", "values": {"dpi": 300, "element": 0.2, "margin": 7}},
]
