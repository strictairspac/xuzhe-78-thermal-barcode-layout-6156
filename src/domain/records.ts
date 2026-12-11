import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "content", "label": "Code 39 基本字符", "type": "text"},
  {"key": "width", "label": "标签总宽", "type": "number", "unit": "mm", "min": 1, "max": 300, "step": 0.1},
  {"key": "margin", "label": "设备单边留边", "type": "number", "unit": "mm", "min": 0, "max": 40, "step": 0.1},
  {"key": "quiet", "label": "版房最小单侧静区", "type": "number", "unit": "mm", "min": 0, "max": 30, "step": 0.1},
  {"key": "checksum", "label": "附加校验字符", "type": "select", "options": ["无", "含 Mod 43"]},
]

export const seedRecords: Item[] = [
  {"id": "BC01", "name": "墙面索引", "group": "架签", "values": {"content": "A12-03", "width": 65, "margin": 1, "quiet": 3, "checksum": "无"}, "note": "长边横向排条，保留两端留白。"},
  {"id": "BC02", "name": "玻璃门副标", "group": "门贴", "values": {"content": "CASE7", "width": 55, "margin": 1.4, "quiet": 3, "checksum": "无"}, "note": "窄门贴的二维码另版，当前只核对横条。"},
  {"id": "BC03", "name": "南区抽屉口", "group": "架签", "values": {"content": "B2-014", "width": 58, "margin": 1.5, "quiet": 3, "checksum": "含 Mod 43"}, "note": "需将额外校验字符算进宽度。"},
  {"id": "BC04", "name": "引导台样例", "group": "入口", "values": {"content": "GATE+B", "width": 60, "margin": 1, "quiet": 3, "checksum": "无"}, "note": "保留基本字符集中的加号。"},
  {"id": "BC05", "name": "端架横条", "group": "架签", "values": {"content": "RACK/11", "width": 65, "margin": 1.1, "quiet": 3.5, "checksum": "无"}, "note": "端架要求静区略大。"},
  {"id": "BC06", "name": "访客折页索引", "group": "便签", "values": {"content": "A 12", "width": 43, "margin": 1.5, "quiet": 2, "checksum": "无"}, "note": "编码内的空格是有意义的数据字符。"},
]
