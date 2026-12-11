import { defineStore } from 'pinia'
import { shallowRef, ref } from 'vue'
import { workspace } from './core/state'

export const useWorkspace = defineStore('workspace', () => {
  const state = shallowRef(workspace.state())
  // 签注写在独立 Storage key 上，主状态对象引用可能不变；
  // 用自增版本号保证同窗口签发、选择身份以及跨窗口 storage 事件都能触发重渲染。
  const revision = ref(0)
  workspace.subscribe(() => {
    state.value = workspace.state()
    revision.value += 1
  })
  return { state, revision }
})

export { workspace }
