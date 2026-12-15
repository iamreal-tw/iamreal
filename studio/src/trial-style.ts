export const TRIAL_CSS = `
body { --button-height: 36px; font-size: 14px; line-height: 1.65; accent-color: var(--ink); }
.bar-in, main { max-width: 1480px; }
.bar-in nav { margin-inline-start: auto; }
h1 { font-size: 24px; }
.trial { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 32px; }
/* The fragment selects a fixed return link even when scripts are disabled. */
#return a:not(:target) { display: none; }
#return:not(:has(:target)) #guidelines { display: inline; }
aside p:last-of-type { border-top: 1px solid var(--line); padding-top: 16px; }
.note { font-size: 13px; }
[hidden], #status:empty { display: none !important; }
#canvas { background: var(--soft); padding: 20px; border-radius: 8px; }
#drop { display: flex; gap: 16px; align-items: center; justify-content: center; }
#canvas:has(#preview:empty) #drop {
  min-height: 400px; flex-direction: column; text-align: center;
  border: 2px dashed var(--line); border-radius: 6px; background: var(--bg);
}
#canvas:has(#preview:empty) strong { font-size: 20px; }
#choose, #drop strong { flex: none; white-space: nowrap; }
#choose { margin: 0; width: auto; }
#formats { margin: 0; }
[data-drag] #canvas { outline: 3px dashed var(--you); }
#status, [data-live-problem] { margin: 12px 0 0; text-align: center; background: var(--bg); }
#stage { max-width: 760px; margin: 16px auto; min-height: 240px; align-content: center; }
#preview { max-width: 880px; margin-inline: auto; }
#preview fieldset { margin: 14px 0 0; }
#preview label { margin: 0; display: flex; align-items: center; gap: 5px; font-weight: normal; cursor: pointer; }
#preview input { margin: 0; }
#preview-account-choice { row-gap: 6px; }
#preview-custom-field { max-width: min(100%, 400px); }
.preview-thumbnails, .comment { display: flex; justify-content: center; }
.preview-face-credit { margin: 12px 0 0; font-size: 13px; }
.appearance-option { position: relative; padding: 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
.appearance-option:has(:checked) .appearance-name { font-weight: 700; }
#contrast { grid-column: 1; margin-top: 12px; overflow-wrap: anywhere; }
#contrast p { margin: 4px 0; }
#contrast summary { cursor: pointer; font-weight: bold; }
#contrast table { width: 100%; max-width: 540px; margin-top: 8px; background: var(--bg); }
#contrast th, #contrast td { padding: 4px 8px; text-align: left; }
#contrast td { white-space: nowrap; }
#contrast strong { color: var(--you); }
@media (min-width: 1300px) {
  #canvas:has(#stage) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 244px;
    grid-template-rows: auto 1fr auto;
    gap: 0 24px;
  }
  #preview { display: contents; }
  #stage { grid-area: 1 / 1 / 3; width: 100%; min-width: 0; margin-block: 0; }
  #preview > fieldset { grid-area: 3 / 1; }
  .file-settings { grid-area: 1 / 2; }
  .controls { grid-area: 2 / 2 / 4; }
  #canvas:has(#stage) #drop { flex-wrap: wrap; justify-content: start; gap: 10px 16px; }
  #preview-account-choice { flex-direction: column; }
  #preview-account-choice label { align-items: baseline; }
  #preview-account-choice input[type=radio] { flex: none; }
  #preview-custom-field { flex-basis: auto; }
  .preview-context-options { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
}
@media (max-width: 900px) {
  .trial { grid-template-columns: minmax(0, 1fr); }
  #drop { flex-wrap: wrap; }
}
`;
