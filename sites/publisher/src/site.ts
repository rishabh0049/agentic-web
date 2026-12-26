import { startAssistant } from '../../../src/shared/assistant.ts';
import { openDialog } from '../../../src/shared/dialog.ts';
import { organisation, service, store } from './instance.ts';
import { makeReview } from './page-actions.ts';

const engine = await startAssistant(service.greeting);

if (engine) {
  engine.onActionConfirm = makeReview({
    store,
    organisation: organisation.name,
    ownOrigin: location.origin,
    runtimeReview: engine.onActionConfirm,
    confirm: async (review) => {
      const answer = await openDialog({
        title: review.title,
        message: review.message,
        details: review.details,
        technical: review.technical,
        buttons: [
          { label: review.confirm, value: 'yes', primary: true },
          { label: review.decline, value: 'no' },
        ],
      });
      // Focus goes back where it was; if that was nowhere, to the chat.
      if (document.activeElement === document.body) document.querySelector<HTMLElement>('#ns-input')?.focus();
      return answer === 'yes';
    },
  });
}
