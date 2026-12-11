<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { decisionLabel } from '../core/endorsements'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const error = ref('')

const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
// app.revision 在签发、选身份或其他窗口写入 storage 事件后自增，驱动下列读数重新计算
const endorsements = computed(() => {
  app.revision
  return run.value ? workspace.endorsements(run.value.id) : []
})
const approvedSheets = computed(() => {
  app.revision
  return run.value ? workspace.approvedSheets(run.value.id) : 0
})
const batchSize = computed(() => {
  app.revision
  return workspace.batchSize()
})
const reviewer = computed(() => {
  app.revision
  return workspace.currentReviewer()
})
const isReviewer = computed(() => app.state.role === 'reviewer')
// 截版员视角：是否已有「等实扫」意见，决定今晚能否放行
const hasWait = computed(() => endorsements.value.some(item => item.decision === 'wait_scan'))

function choose(id: string) {
  selected.value = id
  error.value = ''
}

function pickReviewer(event: Event) {
  error.value = workspace.chooseReviewer((event.target as HTMLSelectElement).value)
}

function sign(decision: 'trial_one' | 'wait_scan') {
  if (!run.value) return
  const note = decision === 'trial_one' ? '建议试印一张' : '建议等实扫'
  error.value = workspace.sign(run.value.id, note)
}

function download() {
  if (!run.value) return
  exportHandoff(run.value, batchSize.value)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="同一份校样保留每位复核员的原签注，并据全部签注算出今晚准印张数。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>

        <section class="panel voucher">
          <div class="actions">
            <h2>交接凭证</h2>
            <StatusPill :tone="endorsements.length ? 'good' : 'neutral'">{{ endorsements.length ? '已收签注 ' + endorsements.length + ' 条' : '待签注' }}</StatusPill>
          </div>

          <dl class="metrics approval-metric">
            <div class="metric">
              <dt>本批校样</dt>
              <dd><strong>{{ batchSize }}</strong><small>份 · 明早凭实扫整批开印</small></dd>
            </div>
            <div class="metric">
              <dt>今晚准印张数</dt>
              <dd>
                <strong :class="{ zero: approvedSheets === 0 }">{{ approvedSheets }} 张</strong>
                <small v-if="!endorsements.length">尚未收到复核签注</small>
                <small v-else-if="hasWait">有复核员要求等实扫，今晚不试印，纸张留库</small>
                <small v-else>全票同意试印，最多打一张留实样</small>
              </dd>
            </div>
          </dl>

          <div class="endorsement-list">
            <h3>原始签注（{{ endorsements.length }}）</h3>
            <p v-if="!endorsements.length" class="empty-note">这份校样还没有签注。</p>
            <article v-for="item in endorsements" :key="item.reviewerId" class="endorsement">
              <div class="endorsement-head">
                <strong>{{ item.reviewerName }}</strong>
                <StatusPill :tone="item.decision === 'trial_one' ? 'good' : 'warn'">{{ decisionLabel(item.decision) }}</StatusPill>
              </div>
              <p class="signed-note">{{ item.note }}</p>
              <small class="endorsement-time">首次签发 {{ rowTime(item.at) }}<template v-if="item.updatedAt !== item.at"> · 更新 {{ rowTime(item.updatedAt) }}</template></small>
            </article>
          </div>

          <template v-if="isReviewer">
            <label class="field reviewer-pick"><span>本窗口复核员身份</span>
              <select :value="reviewer?.id ?? ''" @change="pickReviewer">
                <option value="" disabled>请选择复核员</option>
                <option v-for="person in workspace.reviewers" :key="person.id" :value="person.id">{{ person.name }}</option>
              </select>
            </label>
            <div class="actions action-row">
              <AppButton primary :disabled="!reviewer" @click="sign('trial_one')">建议试印一张</AppButton>
              <AppButton :disabled="!reviewer" @click="sign('wait_scan')">建议等实扫</AppButton>
            </div>
          </template>
          <p v-else class="empty-note">请切换到复核员身份后签发；截版员可直接查看本页结论。</p>

          <div class="actions action-row">
            <AppButton :disabled="app.state.role === 'reader'" @click="download">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
