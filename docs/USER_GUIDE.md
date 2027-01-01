# User guide

Errata Care Desk keeps a signed copy of what organisations told you and shows which of your
plans a later correction breaks. Try it at https://errata-desk.pages.dev. The three
organisations in the demo are fictional.

- [The one-minute walkthrough](#the-one-minute-walkthrough)
- [The organisations' websites](#the-organisations-websites)
- [Your own plan](#your-own-plan)
- [Hearing about changes](#hearing-about-changes)
- [The assistant](#the-assistant)
- [Your data](#your-data)
- [For publishers](#for-publishers)
- [What the messages mean](#what-the-messages-mean)

## The one-minute walkthrough

No account or API key is needed. The button at the top right switches between light and
dark; until you use it, the page follows your device.

**1. Start.** Press **Start the 1-minute demo**.

![The start page](images/start.png)

**2. Allow contact.** Nothing is requested from another site until you agree.

![Consent question naming the three organisations and their addresses](images/consent.png)

**3. See the plan.** Three steps, each resting on a signed notice. Open **Proof** on any
receipt to see the signing key.

![Three planned steps and the receipts they rest on](images/planned.png)

**4. Check a week later.** Press **Jump one week ahead**, then **Check for corrections**.
One step must be redone, one changed but still works, and one is unchanged.

![One step marked "Redo this step" with the old and new text](images/desk.png)

**5. Fix it.** Press **Update my plan**, confirm the suggested date and save.

![The update form with a date that meets the new deadline](images/update.png)

**6. Try to fool it.** One demo file has a sentence edited after it was signed.

![The forged file is refused](images/forged.png)

## The organisations' websites

Each demo organisation has a website of its own: a county grants office, a family clinic and
a ride service. Use made-up details. Nothing leaves the page, and it forgets on reload.

![The grants office website](images/publisher.png)

**Apply, request or book.** Fill in the form. The signed rule that applies is shown under
the field it governs, and a day that breaks it is refused with the reason.

**Or ask.** Press **Ask us** and say what you want. The assistant can fill in the form or
send it. Before either, you see every value and can say no. It needs your AI provider key.

![The assistant asking before it books a ride](images/ask-send.png)

What was sent stays on the page until you reload, with a link to watch its date.

![A ride booked through the assistant and listed under what was sent](images/booked.png)

**When a rule changes.** Tick **Demo: show this page one week later**. The old wording is
struck through beside the field, and what you already sent is marked if it no longer works.
**Choose a new day** replaces it.

![A correction beside the field, and an application that needs a new day](images/corrected.png)

**Watch the date.** **Watch this date in Errata** opens the desk and asks before adding the
step to your plan.

![The desk asking whether to add the step](images/watch.png)

|                                            |                                                   |
| ------------------------------------------ | ------------------------------------------------- |
| ![The clinic's website](images/clinic.png) | ![The ride service's website](images/transit.png) |

## Your own plan

Under **Add your own**, pick an organisation and press **Read its notices**, then **Plan
around this** on the notice you rely on. Say what you will do and when.

![A publisher's notices with a button to plan around each](images/add-own.png)

To follow any other site that publishes an `errata.json`, paste its address and press
**Follow**. A followed site is always shown by its real address first, whatever it calls
itself. **Stop following** removes it and what you saved from it.

**Update my plan** appears when a step is broken, **Got it** when a change does not affect
your dates, and **Undo** right after removing a step.

## Hearing about changes

Errata cannot message you while it is closed. Under **Don't rely on remembering**:

![Calendar reminders, subscriptions and automatic checks](images/informed.png)

- **Add to my calendar** saves reminders before each date and a weekly prompt to check.
- **Subscribe** adds an organisation's calendar, so corrections appear there by themselves.
- **Check for me automatically** reads those organisations each time you open the page. It
  is off until you turn it on, and you can turn it off again.

## The assistant

The assistant opens in a panel beside your plan on a wide screen; elsewhere press **Ask the
assistant**. An organisation's website keeps its panel closed until you press **Ask us**. The
panel has two tabs, **Chat** and **AI settings**, and closes with the cross. It is
optional and needs your own AI provider key: open the **AI settings** tab,
paste the key and save. Your messages, and whatever it reads from your plan, go to that
provider.

The buttons above the chat ask the common questions in one click. Other things to ask:

- "What does my plan rest on?"
- "Has anything been corrected since I made my plan?"
- "Ask Dial-a-Ride how far ahead a ride must be booked."
- "Fix the step that no longer works."
- "Remind me before my dates."
- "Ask RecallDesk whether any adult bed rail has been recalled."

If it needs a date, it shows a form in the chat:

![The assistant asking for a new date with a form](images/agent-form.png)

Before it contacts an organisation's own assistant you see who and exactly what:

![Consent card with the organisation, its address and the request](images/partner-consent.png)

![The answer, after allowing](images/partner-answer.png)

RecallDesk is not one of the demo organisations. It is another team's assistant that searches
U.S. recall records for products, food and vehicles. Ask about the thing, not the person. Its
answer is never saved to your record, and finding no match does not prove an item is safe.

Before it changes your record, a dialog shows the change. A request that contains the name
you saved, an email address, a phone number or characters that cannot be seen, or that is too
long to read on the card, is not sent.

## Your data

Everything stays in this browser. **Download my record** saves a copy; **Restore from
a file** brings it back, confirming every saved notice with its publisher; **Delete my
record** removes it, along with the assistant's history and any "Always allow" choice. Your AI key is
removed separately, in **AI settings**.

## For publishers

Each organisation's website verifies its own notices and shows its corrections log.

To publish your own without a command line, open `publish.html` on the desk. Create a key,
download it and keep it safe, add your notices, then upload `errata.json` and `errata.ics`
to your site. To change something later, open the live file with your key.

![The publishing page with a signed notice](images/publish.png)

The page also gives you two lines to paste into your website, which show the notices and
what changed there after checking the signature.
See also the
[protocol](PROTOCOL.md).

## What the messages mean

| Status               | Meaning                                       | Do this               |
| -------------------- | --------------------------------------------- | --------------------- |
| Planned              | Not checked yet                               | Check for corrections |
| No change            | The notice is as it was                       | Nothing               |
| Changed, still works | It changed; your dates still fit              | Read the new text     |
| Redo this step       | Your plan no longer fits                      | Update my plan        |
| Read the change      | It changed and cannot be judged automatically | Read it and decide    |
| Withdrawn            | The organisation took it back                 | Do not rely on it     |
| Cannot verify        | Offline, out of date, altered or rewritten    | Ask the organisation  |

"Cannot verify" never means "nothing changed".
