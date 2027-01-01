import { validateThinCallerYaml } from './guard';
import { reducedMotion } from './motion';

const good = document.querySelector<HTMLTextAreaElement>('#file')?.defaultValue ?? '';
const files: Readonly<Record<string, string>> = {
  good,
  steps: 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test',
  other: 'on: push\njobs:\n  test:\n    uses: someone/else/.github/workflows/ci.yml@v1'
};

/** What each answer of the guard means, in a few words. */
const plain: Readonly<Record<string, string>> = {
  INLINE_STEPS_FORBIDDEN: 'This job has steps of its own.',
  INLINE_RUN_FORBIDDEN: 'This job runs a command of its own.',
  MISSING_CENTRAL_USES: 'This job doesn’t call a shared workflow.',
  NON_CENTRAL_USES: 'This job calls a workflow from somewhere else, or a version that isn’t allowed.',
  NO_JOBS_DEFINED: 'This file has no jobs.'
};

/** Sends the bar down the line. The guard decides whether it gets past the first gate. */
export function startLine(): void {
  const form = document.querySelector<HTMLFormElement>('.desk');
  const file = form?.querySelector<HTMLTextAreaElement>('textarea');
  const answer = form?.querySelector<HTMLElement>('#answer');
  const line = document.querySelector<HTMLElement>('.belt');
  if (!form || !file || !answer || !line) return;
  let run = 0;
  const say = (state: string, title: string, text: string, code = ''): void => {
    answer.dataset['state'] = state;
    const head = document.createElement('strong');
    head.textContent = title;
    answer.replaceChildren(head, ` ${text}`);
    if (code) { const mark = document.createElement('code'); mark.textContent = code; answer.append(' ', mark); }
  };
  const back = (): void => { run += 1; line.dataset['at'] = '0'; file.removeAttribute('aria-invalid'); };
  const push = async (): Promise<void> => {
    back();
    const mine = run;
    const [first] = validateThinCallerYaml('ferro.yml', file.value);
    const calm = reducedMotion.matches;
    if (!calm) { void line.offsetWidth; await new Promise(done => setTimeout(done, 250)); }
    if (mine !== run) return;
    line.dataset['at'] = first ? 'stopped' : 'through';
    if (!calm) await new Promise(done => setTimeout(done, 900));
    if (mine !== run) return;
    if (first) {
      file.setAttribute('aria-invalid', 'true');
      say('stopped', 'Stopped in the first gate.', plain[first.code] ?? first.message, first.code);
    } else say('through', 'Through the first gate.', 'On GitHub, the other four come next.');
  };
  form.addEventListener('submit', event => { event.preventDefault(); void push(); });
  file.addEventListener('input', back);
  for (const button of form.querySelectorAll<HTMLButtonElement>('[data-file]')) button.addEventListener('click', () => {
    file.value = files[button.dataset['file'] ?? ''] ?? good;
    file.scrollLeft = 0;
    void push();
  });
}
