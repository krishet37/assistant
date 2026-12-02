// Visible automation (#13, #13b, #13c) — make Friday's silent machine control
// something you WATCH happen. The cursor physically glides to each element,
// pauses so you can follow, then acts, narrating. Turns learned-skill replay and
// operateApp into a demo-stealer. Built on mouse.move + UIA element COORDINATES
// (uia.perceive returns x/y/w/h). Every dep is injected -> fully testable, and it
// degrades gracefully if an element has no coordinates (acts without the glide).

const DEFAULT_PACE = 450; // ms pause between visible steps so a human can follow
const sleepMs = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(ms, 4000))));
const center = (el) => ({ x: Math.round((el.x || 0) + (el.w || 0) / 2), y: Math.round((el.y || 0) + (el.h || 0) / 2) });
const norm = (s) => String(s || "").toLowerCase().trim();
function findEl(elements, name) {
  const want = norm(name);
  return (elements || []).find((e) => norm(e.name) === want)
    || (elements || []).find((e) => { const n = norm(e.name); return n && (n.includes(want) || want.includes(n)); })
    || null;
}

// guide(target, { perceive, move, narrate, window }) — point the cursor at a named
// element and describe it (#13). A light "highlight" hook can draw a ring later.
async function guide(target, { perceive, move, narrate = () => {}, highlight, window = "" } = {}) {
  const p = await perceive({ window });
  if (p.error) return { ok: false, error: p.error };
  const el = findEl(p.elements, target);
  if (!el) return { ok: false, error: `couldn't find "${target}"` };
  if (el.x == null) return { ok: false, error: `"${el.name}" has no coordinates to point at` };
  const c = center(el);
  const r = await move(c.x, c.y);
  if (highlight) try { await highlight({ ...c, w: el.w, h: el.h, label: el.name }); } catch {}
  await narrate(`this one, ${el.name}`);
  return { ok: !!(r && r.ok !== false), element: el.name, at: c };
}

// watchItWork(steps, { perceive, move, act, narrate, highlight, window, pace }) —
// run a sequence VISIBLY: glide cursor to each element, pause, narrate, act (#13b).
async function watchItWork(steps, { perceive, move, act, narrate = () => {}, highlight, window = "", pace = DEFAULT_PACE, sleep = sleepMs } = {}) {
  if (!Array.isArray(steps) || !steps.length) return { ok: false, error: "no steps to run" };
  const done = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    // keyboard/scroll steps have no element — just narrate + act.
    if (step.name) {
      const p = await perceive({ window });
      if (p.error) return { ok: false, error: p.error, steps: done };
      const el = findEl(p.elements, step.name);
      if (!el) return { ok: false, failedStep: i + 1, error: `"${step.name}" not found`, steps: done };
      if (el.x != null && move) { const c = center(el); await move(c.x, c.y); if (highlight) try { await highlight({ ...c, w: el.w, h: el.h, label: el.name }); } catch {} }
      await narrate(`${step.verb} ${el.name}`);
      await sleep(pace);
      const r = await act({ window, verb: step.verb, name: el.name, type: el.type, value: step.value });
      done.push({ verb: step.verb, name: el.name, ok: !!(r && r.ok) });
      if (!(r && r.ok)) return { ok: false, failedStep: i + 1, steps: done };
    } else {
      await narrate(step.verb);
      await sleep(pace);
      const r = await act({ window, verb: step.verb, value: step.value });
      done.push({ verb: step.verb, ok: !!(r && r.ok) });
      if (!(r && r.ok)) return { ok: false, failedStep: i + 1, steps: done };
    }
  }
  return { ok: true, ran: done.length, steps: done };
}

// autoFill(fields, { perceive, move, focus, type, narrate, window }) — fill a form
// visibly: for each {field, value}, glide to the field, focus it, and type (#13c).
// focus(el) brings the field active (e.g. a click); type(value) types into it.
async function autoFill(fields, { perceive, move, focus, type, narrate = () => {}, window = "", pace = DEFAULT_PACE, sleep = sleepMs } = {}) {
  if (!Array.isArray(fields) || !fields.length) return { ok: false, error: "no fields to fill" };
  const p = await perceive({ window });
  if (p.error) return { ok: false, error: p.error };
  const done = [];
  for (const { field, value } of fields) {
    const el = findEl(p.elements, field);
    if (!el) { done.push({ field, ok: false, error: "not found" }); continue; }
    if (el.x != null && move) { const c = center(el); await move(c.x, c.y); }
    if (focus) await focus({ window, name: el.name, type: el.type, at: el.x != null ? center(el) : null });
    await narrate(`filling ${el.name}`);
    await sleep(pace);
    const r = await type(value, { window, name: el.name });
    done.push({ field: el.name, ok: !!(r && r.ok !== false) });
  }
  return { ok: done.every((d) => d.ok), filled: done.filter((d) => d.ok).length, fields: done };
}

module.exports = { guide, watchItWork, autoFill, center, findEl };
