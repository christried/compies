<script setup lang="ts">
import { CrownIcon } from '~/utils/common/memphis-icons'

// The notice „Du darfst jetzt hosten“ (#461, spec #1092 stories 1 to 8): a User the Platform admin granted the Host permission is told once, on the next
// page they open, when the page is calm. Mounted once in app.vue. „Event erstellen“ goes to the setup of a new Event; it, „Später“, Escape and a click
// beside it all close it for good.
const { t } = useI18n()
const { open, dismiss } = useHostNotice()

function create() {
  void dismiss()
  void navigateTo('/neu')
}
</script>

<template>
  <ConfirmModal
    :open="open"
    :title="t('hostNotice.title')"
    :icon="CrownIcon"
    :confirm-label="t('hostNotice.create')"
    :cancel-label="t('hostNotice.later')"
    @confirm="create"
    @cancel="dismiss"
  >
    {{ t('hostNotice.text') }}
  </ConfirmModal>
</template>
