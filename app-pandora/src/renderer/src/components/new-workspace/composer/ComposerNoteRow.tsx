import React, { useId } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES } from '@/lib/text-input/paste/text-control-paste-model'
import {
  measureTextControlPasteByteLength,
  pasteTextIntoTextControl,
  shouldHandleTextControlPaste
} from '@/lib/text-input/paste/text-control-paste'

type ComposerNoteRowProps = {
  note: string
  onNoteChange: (value: string) => void
  rowClassName: string
  keyClassName: string
  inputClassName: string
}

export function ComposerNoteRow({
  note,
  onNoteChange,
  rowClassName,
  keyClassName,
  inputClassName
}: ComposerNoteRowProps): React.JSX.Element {
  const t = useTranslate()
  const noteInputId = useId()

  const handleNotePaste = React.useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData('text/plain')
    const byteLengthMeasurement = measureTextControlPasteByteLength(text, {
      stopAfterBytes: TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES
    })
    if (
      !byteLengthMeasurement.exceededLimit &&
      !shouldHandleTextControlPaste(text, { measuredByteLength: byteLengthMeasurement.byteLength })
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const textarea = event.currentTarget
    void pasteTextIntoTextControl(textarea, text, {
      source: 'clipboard',
      canContinue: (target) => target.ownerDocument.activeElement === target
    })
      .then((result) => {
        if (result.status === 'rejected' && result.reason === 'too-large') {
          toast.error(
            translate(
              'auto.components.NewWorkspaceComposerCard.notePasteTooLarge',
              'Paste is too large for the note field.'
            )
          )
        }
      })
      .catch(() => {})
  }, [])

  return (
    <div className={rowClassName}>
      <label htmlFor={noteInputId} className={keyClassName}>
        {t('auto.components.NewWorkspaceComposerCard.f8728aa4f9', 'Note')}
      </label>
      <div className="flex min-w-0 items-center">
        <textarea
          id={noteInputId}
          value={note}
          onChange={(event) => onNoteChange(event.target.value)}
          onPaste={handleNotePaste}
          placeholder={t('auto.components.NewWorkspaceComposerCard.addNote', 'Add note')}
          rows={1}
          className={cn(
            inputClassName,
            'h-auto min-h-7 max-h-28 resize-none overflow-y-auto py-1 leading-5 scrollbar-sleek [field-sizing:content]'
          )}
        />
      </div>
    </div>
  )
}
