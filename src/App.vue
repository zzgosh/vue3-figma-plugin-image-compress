<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Switch, SwitchGroup, SwitchLabel } from '@headlessui/vue'
import { handleSingleFile, handleMultipleFiles } from './utils/fileHandler'
import { type CompressionLevel } from './utils/constants'

const formats = { PNG: 'PNG', JPG: 'JPG', WEBP: 'WebP' }
const scales = ['0.5x', '1x', '2x', '3x', '4x', '6x', '8x']
const format = ref('PNG')
const compressionLevel = ref<CompressionLevel>('medium')
const exportScale = ref('1x')
const originalSize = ref(0)
const compressedSize = ref(0)
const selectedCount = ref(0)
const isExporting = ref(false)
const disableSuffix = ref<boolean>(false)
const rememberSettings = ref(false)
const switches = [
  { label: 'Disable Suffix', enabled: disableSuffix },
  { label: 'Remember Settings', enabled: rememberSettings }
]
const exportWasCompressed = ref(false)

const compressedElementIds = ref<string[]>([])

const errorMessage = ref('')
const showError = ref(false)

const compressionTime = ref(0)
const compressionStartTime = ref(0)

const showErrorMessage = (message: string) => {
  errorMessage.value = message
  showError.value = true
  setTimeout(() => {
    showError.value = false
  }, 3000)
}

const getElementIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return value.filter((id): id is string => typeof id === 'string')
}

const isCompressionLevel = (value: unknown): value is CompressionLevel =>
  value === 'none' || value === 'light' || value === 'medium' || value === 'extreme'

const exportSettings = computed(() => ({
  format: format.value,
  compressionLevel: compressionLevel.value,
  exportScale: exportScale.value,
  disableSuffix: disableSuffix.value
}))

let settingsEdited = false
let restoringSettings = false
watch([rememberSettings, exportSettings], ([remember, settings], [wasRemembered]) => {
  if (restoringSettings) return
  settingsEdited = true
  if (remember || wasRemembered) {
    parent.postMessage({ pluginMessage: { type: 'save-settings', settings: remember ? settings : null } }, '*')
  }
}, { flush: 'sync' })

const restoreSettings = (settings: typeof exportSettings.value | undefined) => {
  // Do not overwrite an edit made while clientStorage was reading.
  if (settingsEdited || !settings) return
  if (
    !Object.keys(formats).includes(settings.format) ||
    !isCompressionLevel(settings.compressionLevel) ||
    !scales.includes(settings.exportScale) ||
    typeof settings.disableSuffix !== 'boolean'
  ) return

  restoringSettings = true
  format.value = settings.format
  compressionLevel.value = settings.compressionLevel
  exportScale.value = settings.exportScale
  disableSuffix.value = settings.disableSuffix
  rememberSettings.value = true
  restoringSettings = false
}

const exportElements = async () => {
  if (isExporting.value) return
  isExporting.value = true

  try {
    await parent.postMessage(
      {
        pluginMessage: {
          type: 'export-elements',
          ...exportSettings.value
        }
      },
      '*'
    )
  } catch (error) {
    console.error('Export failed:', error)
  }
}

onMounted(() => {
  window.onmessage = async (event) => {
    const msg = event.data?.pluginMessage
    if (!msg || typeof msg.type !== 'string') return

    if (msg.type === 'settings-loaded') {
      restoreSettings(msg.settings)
    } else if (msg.type === 'download') {
      try {
        compressionStartTime.value = Date.now()
        const activeCompressionLevel = isCompressionLevel(msg.compressionLevel) ? msg.compressionLevel : compressionLevel.value
        const activeDisableSuffix = Boolean(msg.disableSuffix)
        let result
        if (msg.files.length === 1) {
          result = await handleSingleFile(msg.files[0], activeCompressionLevel, activeDisableSuffix)
        } else {
          result = await handleMultipleFiles(msg.files, activeCompressionLevel, activeDisableSuffix)
        }
        compressionTime.value = (Date.now() - compressionStartTime.value) / 1000

        originalSize.value = result.originalSize
        compressedSize.value = result.compressedSize
        exportWasCompressed.value = activeCompressionLevel !== 'none'
        compressedElementIds.value = getElementIds(msg.elementIds)

        parent.postMessage({ pluginMessage: { type: 'export-complete' } }, '*')
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : '未知错误'
        showErrorMessage(`压缩失败: ${errorMessage}`)
        parent.postMessage({ pluginMessage: { type: 'export-failed' } }, '*')
      } finally {
        isExporting.value = false
      }
    } else if (msg.type === 'selectionChange') {
      const currentIds = getElementIds(msg.elementIds)
      selectedCount.value = typeof msg.count === 'number' ? msg.count : 0
      const hasSelectionChanged = !areArraysEqual(currentIds, compressedElementIds.value)

      if (hasSelectionChanged) {
        originalSize.value = 0
        compressedSize.value = 0
        compressionTime.value = 0
        exportWasCompressed.value = false
      }
    }
  }
  parent.postMessage({ pluginMessage: { type: 'load-settings' } }, '*')
})

const areArraysEqual = (arr1: string[], arr2: string[]) => {
  if (arr1.length !== arr2.length) return false
  const set1 = new Set(arr1)
  return arr2.every((id) => set1.has(id))
}

const formatSize = (size: number) => {
  if (size >= 1024 * 1024) {
    return (size / (1024 * 1024)).toFixed(2) + ' MB'
  }
  return (size / 1024).toFixed(2) + ' KB'
}

const sizeChangePercentage = () => {
  if (originalSize.value === 0) return '0'
  return ((compressedSize.value / originalSize.value - 1) * 100).toFixed(1)
}

const sizeChangeLabel = () => {
  const percentage = Number(sizeChangePercentage())
  const prefix = percentage > 0 ? '+' : ''
  return `${prefix}${sizeChangePercentage()}%`
}

const getFileCountText = () => {
  const count = selectedCount.value
  const action = exportWasCompressed.value ? 'Compressed' : 'Exported'
  return `${action} ${count} image${count > 1 ? 's' : ''}`
}

</script>

<template>
  <div class="pt-5 px-5">
    <div class="flex items-center mb-4">
      <label for="format" class="flex-none w-[112px] block text-sm leading-6 text-gray-500">Format</label>
      <select
        id="format"
        v-model="format"
        class="flex-1 block rounded-md border-0 py-1.5 pl-3 pr-10 text-sm text-gray-950 ring-1 ring-inset ring-gray-300 focus:ring-2 focus:ring-indigo-600 sm:text-sm sm:leading-6"
      >
        <option v-for="(label, value) in formats" :key="value" :value="value">{{ label }}</option>
      </select>
    </div>

    <div class="flex items-center mb-4">
      <label for="compression" class="flex-none w-[112px] block text-sm leading-6 text-gray-500">Compression</label>
      <select
        id="compression"
        v-model="compressionLevel"
        class="flex-1 block rounded-md border-0 py-1.5 pl-3 pr-10 text-sm text-gray-950 ring-1 ring-inset ring-gray-300 focus:ring-2 focus:ring-indigo-600 sm:text-sm sm:leading-6"
      >
        <option value="none">None</option>
        <option value="light">Light</option>
        <option value="medium">Medium</option>
        <option value="extreme">Extreme</option>
      </select>
    </div>

    <div class="flex items-center mb-4">
      <label for="scale" class="flex-none w-[112px] block text-sm leading-6 text-gray-500">Scale</label>
      <select
        id="scale"
        v-model="exportScale"
        class="flex-1 block rounded-md border-0 py-1.5 pl-3 pr-10 text-sm text-gray-950 ring-1 ring-inset ring-gray-300 focus:ring-2 focus:ring-indigo-600 sm:text-sm sm:leading-6"
      >
        <option v-for="scale in scales" :key="scale" :value="scale">{{ scale }}</option>
      </select>
    </div>

    <SwitchGroup v-for="item in switches" :key="item.label" as="div" class="flex items-center justify-between mb-5">
      <span class="flex flex-grow flex-col">
        <SwitchLabel as="span" class="text-sm text-gray-500" passive>{{ item.label }}</SwitchLabel>
      </span>
      <Switch
        v-model="item.enabled.value"
        :class="[
          item.enabled.value ? 'bg-blue-500' : 'bg-gray-200',
          'relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out'
        ]"
      >
        <span
          aria-hidden="true"
          :class="[
            item.enabled.value ? 'translate-x-5' : 'translate-x-0',
            'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out'
          ]"
        />
      </Switch>
    </SwitchGroup>

    <button
      @click="exportElements"
      type="button"
      :disabled="selectedCount === 0 || isExporting"
      class="w-full inline-flex items-center justify-center rounded-md px-3 py-2 text-sm text-white shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      :class="[selectedCount === 0 ? 'bg-gray-400 cursor-not-allowed' : isExporting ? 'bg-blue-500' : 'bg-blue-500 hover:bg-blue-600']"
    >
      {{ isExporting ? 'Exporting...' : `Export (${selectedCount})` }}
    </button>

    <!-- 替换提示信息部分 -->
    <div class="mt-4">
      <div v-if="selectedCount === 0" class="text-sm text-gray-500">Please select images to export</div>

      <div v-if="selectedCount > 0 && originalSize > 0">
        <p class="text-sm text-gray-500 mb-1">{{ getFileCountText() }}</p>
        <p v-if="exportWasCompressed" class="text-[13px]/[18px] text-gray-500">
          {{ formatSize(originalSize) }}
          <span class="mx-[2px]">→</span>
          {{ formatSize(compressedSize) }},
          <span class="ml-[2px]" :class="Number(sizeChangePercentage()) < 0 ? 'text-green-600' : 'text-gray-500'">{{ sizeChangeLabel() }}</span
          ><span class="text-gray-500">, {{ compressionTime.toFixed(1) }}s</span>
        </p>
        <p v-else class="text-[13px]/[18px] text-gray-500">
          {{ formatSize(compressedSize) }},
          <span class="text-gray-500">{{ compressionTime.toFixed(1) }}s</span>
        </p>
      </div>
    </div>

    <!-- 在 template 中添加错误提示组件 -->
    <div v-if="showError" class="fixed top-4 right-4 bg-red-100 border border-red-400 text-orange-600 px-4 py-3 rounded" role="alert">
      <span class="block sm:inline">{{ errorMessage }}</span>
    </div>
  </div>
</template>

<style></style>
