import { $, $$, escapeHtml, toast, emptyState } from './common.js';

let storyState = null;
let storyLoaded = false;
let transitionDefinitions = [];

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    ...options
  });
  let payload = null;
  try { payload = await response.json(); } catch { payload = null; }
  if (response.status === 401) {
    location.replace(`/gm/login/?next=${encodeURIComponent('/gm/#story')}`);
    throw new Error('Session expired.');
  }
  if (!response.ok) throw new Error(payload?.error?.message || 'Request failed.');
  return payload;
}

function storyMarkup() {
  return `
    <div class="section-heading">
      <div><p class="eyebrow">STORY CONTEXT</p><h2>Scenario / Scene / Encounter</h2><p class="muted">Single-campaign MVP narrative structure. Combat remains the authoritative Round / Turn runtime.</p></div>
      <button id="story-refresh" class="button button-small button-ghost" type="button">Refresh</button>
    </div>
    <div id="story-status" class="auth-status" hidden role="status" aria-live="polite"></div>
    <section class="panel">
      <div class="panel-heading"><div><h3>Create Scenario</h3><span id="story-campaign-name" class="muted">D&D Campaign</span></div></div>
      <div class="form-grid compact-grid">
        <label class="field"><span>Name</span><input id="story-new-scenario-name" class="input" maxlength="120" placeholder="e.g. The Night Zoo"></label>
        <label class="field"><span>Summary</span><input id="story-new-scenario-summary" class="input" maxlength="5000" placeholder="Short adventure summary"></label>
      </div>
      <div class="form-actions"><button id="story-create-scenario" class="button" type="button">Create Scenario</button></div>
    </section>
    <div id="story-list" class="stack-list"></div>
  `;
}

function ensureStoryUi() {
  if (!$('#story-side-link')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'story-side-link';
    button.className = 'side-link';
    button.dataset.view = 'story';
    button.textContent = 'Story';
    $('#combat-side-link')?.before(button);
    button.addEventListener('click', showStoryView);
  }

  if (!$('#view-story')) {
    const section = document.createElement('section');
    section.id = 'view-story';
    section.className = 'admin-view hidden';
    section.innerHTML = storyMarkup();
    $('#gm-content')?.append(section);
    $('#story-refresh')?.addEventListener('click', () => loadStory());
    $('#story-create-scenario')?.addEventListener('click', createScenario);
    $('#story-list')?.addEventListener('click', handleStoryClick);
  }
}

function setStatus(message = '', kind = '') {
  const box = $('#story-status');
  if (!box) return;
  box.textContent = message;
  box.className = `auth-status${kind ? ` auth-status-${kind}` : ''}`;
  box.hidden = !message;
}

function selected(value, expected) {
  return value === expected ? 'selected' : '';
}

function checkedParticipant(encounter, characterId) {
  return (encounter.participants || []).some(participant => participant.entityType === 'character' && participant.entityId === characterId);
}

function scenarioHtml(scenario) {
  return `<article class="panel" data-scenario-row="${escapeHtml(scenario.id)}">
    <div class="panel-heading">
      <div><div class="row-inline"><h3>${escapeHtml(scenario.name)}</h3><span class="status-pill">${escapeHtml(scenario.status)}</span></div><span class="muted">${escapeHtml(scenario.summary || 'No summary')}</span></div>
    </div>
    <div class="row-inline"><button type="button" class="button button-small" data-story-action="check-readiness" data-scenario-id="${escapeHtml(scenario.id)}">開場準備檢查</button></div>
    <div data-readiness-result role="status" aria-live="polite"></div>
    <details>
      <summary>Edit Scenario</summary>
      <div class="form-grid compact-grid">
        <label class="field"><span>Name</span><input class="input" data-scenario-name value="${escapeHtml(scenario.name)}" maxlength="120"></label>
        <label class="field"><span>Status</span><select class="input" data-scenario-status><option value="active" ${selected(scenario.status, 'active')}>active</option><option value="completed" ${selected(scenario.status, 'completed')}>completed</option><option value="archived" ${selected(scenario.status, 'archived')}>archived</option></select></label>
        <label class="field"><span>Summary</span><textarea class="textarea" data-scenario-summary rows="2">${escapeHtml(scenario.summary || '')}</textarea></label>
        <label class="field"><span>GM Notes</span><textarea class="textarea" data-scenario-notes rows="2">${escapeHtml(scenario.gmNotes || '')}</textarea></label>
      </div>
      <div class="form-actions"><button class="button button-small" type="button" data-story-action="save-scenario" data-scenario-id="${escapeHtml(scenario.id)}">Save Scenario</button></div>
    </details>
    <div class="stack-list">${(scenario.scenes || []).map(scene => sceneHtml(scene, scenario)).join('')}</div>
    <div class="row-inline">
      <input class="input" data-new-scene-name="${escapeHtml(scenario.id)}" maxlength="120" placeholder="New Scene name" ${scenario.status === 'archived' ? 'disabled' : ''}>
      <button class="button button-small button-ghost" type="button" data-story-action="add-scene" data-scenario-id="${escapeHtml(scenario.id)}" ${scenario.status === 'archived' ? 'disabled' : ''}>+ Scene</button>
    </div>
  </article>`;
}

function routeTargetOptions(scenario, sourceSceneId, selectedId = '') {
  const scenes = (scenario?.scenes || []).filter(item => item.id !== sourceSceneId);
  return '<option value="">Select target Scene</option>' + scenes.map(item =>
    `<option value="${escapeHtml(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${escapeHtml(item.name)} · ${escapeHtml(item.status)}</option>`
  ).join('');
}

function transitionConditionsText(definition) {
  return escapeHtml(JSON.stringify(definition?.conditions || [], null, 2));
}

function transitionDefinitionHtml(definition, scene, scenario) {
  const terminal = definition.mode === 'complete_scenario';
  return `<article class="stack-item" style="display:block" data-transition-definition="${escapeHtml(definition.id)}">
    <div class="panel-heading"><div><div class="row-inline"><strong>${escapeHtml(definition.name)}</strong><span class="status-pill">${escapeHtml(definition.status)}</span><span class="tag">${escapeHtml(definition.mode)}</span><span class="tag">v${definition.version}</span></div><p>${terminal ? 'Terminal Scenario completion' : `→ ${escapeHtml((scenario.scenes || []).find(item => item.id === definition.toSceneId)?.name || definition.toSceneId || 'No target')}`}</p></div></div>
    <div class="form-grid compact-grid">
      <label class="field"><span>Name</span><input class="input" data-transition-name value="${escapeHtml(definition.name)}" maxlength="120"></label>
      <label class="field"><span>Status</span><select class="input" data-transition-status><option value="draft" ${selected(definition.status, 'draft')}>draft</option><option value="active" ${selected(definition.status, 'active')}>active</option><option value="archived" ${selected(definition.status, 'archived')}>archived</option></select></label>
      <label class="field"><span>Mode</span><select class="input" data-transition-mode><option value="next_scene" ${selected(definition.mode, 'next_scene')}>next_scene</option><option value="complete_scenario" ${selected(definition.mode, 'complete_scenario')}>complete_scenario</option></select></label>
      <label class="field"><span>Target Scene</span><select class="input" data-transition-target>${routeTargetOptions(scenario, scene.id, definition.toSceneId || '')}</select></label>
      <label class="field"><span>Carry Story flags</span><input class="input" data-transition-carry-flags value="${escapeHtml((definition.carryFlagKeys || []).join(', '))}" placeholder="quest.key_found, route.alpha"></label>
      <label class="field"><span>Character entry sourceSpawnPointId</span><input class="input" data-transition-spawn value="${escapeHtml(definition.targetSourceSpawnPointId || '')}" placeholder="spawn_..."></label>
      <label class="check-field"><input type="checkbox" data-transition-carry-characters ${definition.carryCharacters ? 'checked' : ''}> Carry positioned Characters</label>
      <label class="field"><span>Sort order</span><input class="input" data-transition-sort type="number" step="1" value="${definition.sortOrder || 0}"></label>
      <label class="field" style="grid-column:1/-1"><span>Conditions JSON</span><textarea class="textarea" data-transition-conditions rows="5">${transitionConditionsText(definition)}</textarea></label>
      <label class="field" style="grid-column:1/-1"><span>GM Notes</span><textarea class="textarea" data-transition-notes rows="2">${escapeHtml(definition.gmNotes || '')}</textarea></label>
    </div>
    <div class="form-actions wrap">
      <button class="button button-small" type="button" data-story-action="save-transition" data-transition-id="${escapeHtml(definition.id)}" data-transition-version="${definition.version}">Save Route</button>
      ${definition.status === 'draft' ? `<button class="button button-small button-danger-soft" type="button" data-story-action="delete-transition" data-transition-id="${escapeHtml(definition.id)}" data-transition-version="${definition.version}">Delete Draft</button>` : ''}
    </div>
  </article>`;
}

function transitionDefinitionsHtml(scene, scenario) {
  const definitions = scene.transitions || [];
  return `<details>
    <summary>Transition Definitions (${definitions.length})</summary>
    <p class="muted">Authored routes never auto-transition. Runtime GM explicitly selects one eligible active route.</p>
    <div class="stack-list">${definitions.length ? definitions.map(definition => transitionDefinitionHtml(definition, scene, scenario)).join('') : '<p class="muted">No authored routes yet.</p>'}</div>
    <article class="stack-item" style="display:block" data-new-transition-definition="${escapeHtml(scene.id)}">
      <div class="form-grid compact-grid">
        <label class="field"><span>New route name</span><input class="input" data-new-transition-name maxlength="120" placeholder="e.g. Take the hidden passage"></label>
        <label class="field"><span>Status</span><select class="input" data-new-transition-status><option value="draft">draft</option><option value="active">active</option></select></label>
        <label class="field"><span>Mode</span><select class="input" data-new-transition-mode><option value="next_scene">next_scene</option><option value="complete_scenario">complete_scenario</option></select></label>
        <label class="field"><span>Target Scene</span><select class="input" data-new-transition-target>${routeTargetOptions(scenario, scene.id)}</select></label>
        <label class="field"><span>Carry Story flags</span><input class="input" data-new-transition-carry-flags placeholder="quest.key_found"></label>
        <label class="field"><span>Character entry sourceSpawnPointId</span><input class="input" data-new-transition-spawn placeholder="spawn_..."></label>
        <label class="check-field"><input type="checkbox" data-new-transition-carry-characters checked> Carry positioned Characters</label>
        <label class="field"><span>Sort order</span><input class="input" data-new-transition-sort type="number" step="1" value="0"></label>
        <label class="field" style="grid-column:1/-1"><span>Conditions JSON</span><textarea class="textarea" data-new-transition-conditions rows="4" placeholder='[{"type":"flag_equals","key":"quest.key_found","value":true}]'>[]</textarea></label>
        <label class="field" style="grid-column:1/-1"><span>GM Notes</span><textarea class="textarea" data-new-transition-notes rows="2"></textarea></label>
      </div>
      <div class="form-actions"><button class="button button-small button-ghost" type="button" data-story-action="add-transition" data-scene-id="${escapeHtml(scene.id)}">+ Transition Definition</button></div>
    </article>
  </details>`;
}

function sceneHtml(scene, scenario) {
  const mapSummary = [scene.map?.name, scene.map?.assetRef].filter(Boolean).join(' · ');
  return `<article class="stack-item" style="display:block" data-scene-row="${escapeHtml(scene.id)}">
    <div class="panel-heading">
      <div><div class="row-inline"><h4>${escapeHtml(scene.name)}</h4><span class="tag">Scene</span><span class="status-pill">${escapeHtml(scene.status)}</span></div><p>${escapeHtml(scene.description || 'No description')}${mapSummary ? ` · Map: ${escapeHtml(mapSummary)}` : ''}</p></div>
    </div>
    <details>
      <summary>Edit Scene / Map reference</summary>
      <div class="form-grid compact-grid">
        <label class="field"><span>Name</span><input class="input" data-scene-name value="${escapeHtml(scene.name)}" maxlength="120"></label>
        <label class="field"><span>Status</span><select class="input" data-scene-status><option value="locked" ${selected(scene.status, 'locked')}>locked</option><option value="active" ${selected(scene.status, 'active')}>active</option><option value="completed" ${selected(scene.status, 'completed')}>completed</option></select></label>
        <label class="field"><span>Description</span><textarea class="textarea" data-scene-description rows="2">${escapeHtml(scene.description || '')}</textarea></label>
        <label class="field"><span>GM Notes</span><textarea class="textarea" data-scene-notes rows="2">${escapeHtml(scene.gmNotes || '')}</textarea></label>
        <label class="field"><span>Map Name</span><input class="input" data-scene-map-name value="${escapeHtml(scene.map?.name || '')}" maxlength="200"></label>
        <label class="field"><span>Map Asset Reference</span><input class="input" data-scene-map-ref value="${escapeHtml(scene.map?.assetRef || '')}" maxlength="2000" placeholder="Asset URL / reference"></label>
        <label class="field"><span>Map GM Notes</span><textarea class="textarea" data-scene-map-notes rows="2">${escapeHtml(scene.map?.gmNotes || '')}</textarea></label>
      </div>
      <div class="form-actions"><button class="button button-small" type="button" data-story-action="save-scene" data-scene-id="${escapeHtml(scene.id)}">Save Scene</button></div>
    </details>
    ${transitionDefinitionsHtml(scene, scenario)}
    <div class="stack-list">${(scene.encounters || []).map(encounter => encounterHtml(encounter)).join('')}</div>
    <div class="row-inline">
      <input class="input" data-new-encounter-name="${escapeHtml(scene.id)}" maxlength="120" placeholder="New Encounter name" ${scene.status === 'completed' ? 'disabled' : ''}>
      <button class="button button-small button-ghost" type="button" data-story-action="add-encounter" data-scene-id="${escapeHtml(scene.id)}" ${scene.status === 'completed' ? 'disabled' : ''}>+ Encounter</button>
    </div>
  </article>`;
}

function encounterHtml(encounter) {
  const closed = encounter.status === 'resolved' || encounter.status === 'skipped';
  const combat = encounter.combat;
  const candidates = storyState?.characterCandidates || [];
  const participantChecks = candidates.length
    ? candidates.map(character => `<label class="row-inline"><input type="checkbox" data-encounter-participant="${escapeHtml(encounter.id)}" value="${escapeHtml(character.id)}" ${checkedParticipant(encounter, character.id) ? 'checked' : ''} ${combat || closed ? 'disabled' : ''}><span>${escapeHtml(character.name)} · ${escapeHtml(character.ownerDisplayName)}</span></label>`).join('')
    : '<p class="muted">No active Characters available.</p>';

  return `<article class="stack-item" style="display:block" data-encounter-row="${escapeHtml(encounter.id)}">
    <div class="panel-heading">
      <div><div class="row-inline"><h4>${escapeHtml(encounter.name)}</h4><span class="tag">Encounter</span><span class="status-pill">${escapeHtml(encounter.status)}</span>${combat ? `<span class="tag">Combat ${escapeHtml(combat.status)}</span>` : ''}</div><p>${escapeHtml(encounter.triggerNotes || 'No trigger notes')}</p></div>
      <button class="button button-small" type="button" data-story-action="start-combat" data-encounter-id="${escapeHtml(encounter.id)}" ${(combat || closed || !(encounter.participants || []).some(p => p.entityType === 'character')) ? 'disabled' : ''}>Start Combat</button>
    </div>
    <details>
      <summary>Edit Encounter</summary>
      <div class="form-grid compact-grid">
        <label class="field"><span>Name</span><input class="input" data-encounter-name value="${escapeHtml(encounter.name)}" maxlength="120"></label>
        <label class="field"><span>Status</span><select class="input" data-encounter-status><option value="planned" ${selected(encounter.status, 'planned')}>planned</option><option value="active" ${selected(encounter.status, 'active')}>active</option><option value="resolved" ${selected(encounter.status, 'resolved')}>resolved</option><option value="skipped" ${selected(encounter.status, 'skipped')}>skipped</option></select></label>
        <label class="field"><span>Trigger / Start Notes</span><textarea class="textarea" data-encounter-trigger rows="2">${escapeHtml(encounter.triggerNotes || '')}</textarea></label>
        <label class="field"><span>GM Notes</span><textarea class="textarea" data-encounter-notes rows="2">${escapeHtml(encounter.gmNotes || '')}</textarea></label>
        <label class="field"><span>Resolution Notes</span><textarea class="textarea" data-encounter-resolution rows="2">${escapeHtml(encounter.resolutionNotes || '')}</textarea></label>
      </div>
      <div class="form-actions"><button class="button button-small" type="button" data-story-action="save-encounter" data-encounter-id="${escapeHtml(encounter.id)}">Save Encounter</button></div>
    </details>
    <details>
      <summary>Character Participants (${(encounter.participants || []).filter(p => p.entityType === 'character').length})</summary>
      <div class="stack-list">${participantChecks}</div>
      <div class="form-actions"><button class="button button-small button-ghost" type="button" data-story-action="save-participants" data-encounter-id="${escapeHtml(encounter.id)}" ${combat || closed ? 'disabled' : ''}>Save Participants</button></div>
    </details>
    ${combat ? `<p class="muted">Linked Combat: ${escapeHtml(combat.combatId)} · ${escapeHtml(combat.status)}${combat.roundNumber ? ` · Round ${escapeHtml(combat.roundNumber)}` : ''}</p>` : ''}
  </article>`;
}

function renderStory() {
  $('#story-campaign-name').textContent = storyState?.campaign?.name || 'D&D Campaign';
  const list = $('#story-list');
  const scenarios = storyState?.scenarios || [];
  if (!scenarios.length) {
    list.innerHTML = emptyState('No Scenarios', 'Create the first Scenario for this Campaign.');
    return;
  }
  list.innerHTML = scenarios.map(scenario => scenarioHtml(scenario)).join('');
}

async function loadStory({ quiet = false } = {}) {
  if (!quiet) setStatus('Loading Scenario structure…');
  try {
    const [story, transitionPayload] = await Promise.all([
      api('/api/gm/story'),
      api('/api/gm/scene-transitions')
    ]);
    transitionDefinitions = transitionPayload?.definitions || [];
    const byScene = new Map();
    for (const definition of transitionDefinitions) {
      if (!byScene.has(definition.fromSceneId)) byScene.set(definition.fromSceneId, []);
      byScene.get(definition.fromSceneId).push(definition);
    }
    for (const scenario of story?.scenarios || []) {
      for (const scene of scenario.scenes || []) scene.transitions = byScene.get(scene.id) || [];
    }
    storyState = story;
    storyLoaded = true;
    renderStory();
    setStatus('');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

function showStoryView() {
  ensureStoryUi();
  $$('.side-link').forEach(button => button.classList.toggle('active', button.id === 'story-side-link'));
  $$('.admin-view').forEach(section => section.classList.add('hidden'));
  $('#view-story')?.classList.remove('hidden');
  if ($('#view-title')) $('#view-title').textContent = 'Story';
  history.replaceState(null, '', '#story');
  loadStory({ quiet: storyLoaded });
}

async function createScenario() {
  const name = $('#story-new-scenario-name')?.value || '';
  if (!name.trim()) return toast('Scenario Name is required.', 'error');
  try {
    await api('/api/gm/scenarios', {
      method: 'POST',
      body: JSON.stringify({ name, summary: $('#story-new-scenario-summary')?.value || '' })
    });
    $('#story-new-scenario-name').value = '';
    $('#story-new-scenario-summary').value = '';
    await loadStory({ quiet: true });
    toast('Scenario created.', 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function row(selector, id) {
  return document.querySelector(`${selector}[data-${selector.includes('scenario') ? 'scenario' : selector.includes('scene') ? 'scene' : 'encounter'}-row="${CSS.escape(id)}"]`);
}

function transitionFlagValues(value) {
  return [...new Set(String(value || '').split(/[\s,]+/).map(item => item.trim().toLowerCase()).filter(Boolean))];
}

function transitionConditions(value) {
  let parsed;
  try { parsed = JSON.parse(String(value || '[]')); }
  catch { throw new Error('Transition Conditions 必須係有效 JSON。'); }
  if (!Array.isArray(parsed)) throw new Error('Transition Conditions 必須係 JSON array。');
  return parsed;
}

function transitionBodyFromContainer(container, prefix = '') {
  const attr = name => `[data-${prefix ? `${prefix}-` : ''}transition-${name}]`;
  const mode = $(attr('mode'), container)?.value || 'next_scene';
  return {
    name: $(attr('name'), container)?.value || '',
    status: $(attr('status'), container)?.value || 'draft',
    mode,
    toSceneId: mode === 'next_scene' ? ($(attr('target'), container)?.value || '') : '',
    carryFlagKeys: mode === 'next_scene' ? transitionFlagValues($(attr('carry-flags'), container)?.value) : [],
    carryCharacters: mode === 'next_scene' && Boolean($(attr('carry-characters'), container)?.checked),
    targetSourceSpawnPointId: mode === 'next_scene' ? ($(attr('spawn'), container)?.value || '') : '',
    conditions: transitionConditions($(attr('conditions'), container)?.value),
    sortOrder: Number($(attr('sort'), container)?.value || 0),
    gmNotes: $(attr('notes'), container)?.value || ''
  };
}

async function handleStoryClick(event) {
  const button = event.target.closest?.('[data-story-action]');
  if (!button) return;
  const action = button.dataset.storyAction;
  button.disabled = true;
  try {
    if(action==='check-readiness'){
      const row=button.closest('[data-scenario-row]');
      const output=$('[data-readiness-result]',row);
      const result=await api('/api/gm/scenarios/'+encodeURIComponent(button.dataset.scenarioId)+'/readiness');
      if(!row.isConnected)return;
      const issueMarkup=i=>`<p class="muted">${escapeHtml(i.severity==='BLOCKER'?'必要修正':'提醒')}：${escapeHtml(i.message)}</p>`;
      output.innerHTML=`<div class="panel">${result.issues.map(issueMarkup).join('')}
        ${result.scenes.map(scene=>`<section><strong>${escapeHtml(scene.name)} · ${scene.ready?'地圖條件符合':'需要修正'}</strong>
        <p class="muted">${escapeHtml(scene.mapName||'未綁定地圖')} · Active Runtime ${scene.activeRuns}</p>
        ${scene.issues.map(issueMarkup).join('')}</section>`).join('')}
        <button type="button" class="button button-small" data-readiness-world>前往 World Map／Runtime 配置</button>
        <p class="muted">此檢查不保證所有劇情或戰鬥規則可執行，不會開啟新場景。</p></div>`;
      $('[data-readiness-world]',output)?.addEventListener('click',()=>$('#world-map-side-link')?.click());
      return;
    } else if (action === 'add-transition') {
      const sceneId = button.dataset.sceneId;
      const container = document.querySelector(`[data-new-transition-definition="${CSS.escape(sceneId)}"]`);
      const body = transitionBodyFromContainer(container, 'new');
      if (!body.name.trim()) throw new Error('Transition Definition Name is required.');
      await api(`/api/gm/scenes/${encodeURIComponent(sceneId)}/transitions`, { method: 'POST', body: JSON.stringify(body) });
      toast('Transition Definition created.', 'success');
    } else if (action === 'save-transition') {
      const id = button.dataset.transitionId;
      const container = document.querySelector(`[data-transition-definition="${CSS.escape(id)}"]`);
      const body = transitionBodyFromContainer(container);
      body.expectedVersion = Number(button.dataset.transitionVersion);
      await api(`/api/gm/scene-transitions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
      toast('Transition Definition updated.', 'success');
    } else if (action === 'delete-transition') {
      const id = button.dataset.transitionId;
      await api(`/api/gm/scene-transitions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ expectedVersion: Number(button.dataset.transitionVersion) })
      });
      toast('Draft Transition Definition deleted.', 'success');
    } else if (action === 'save-scenario') {
      const id = button.dataset.scenarioId;
      const container = document.querySelector(`[data-scenario-row="${CSS.escape(id)}"]`);
      await api(`/api/gm/scenarios/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('[data-scenario-name]', container)?.value,
          status: $('[data-scenario-status]', container)?.value,
          summary: $('[data-scenario-summary]', container)?.value,
          gmNotes: $('[data-scenario-notes]', container)?.value
        })
      });
      toast('Scenario updated.', 'success');
    } else if (action === 'add-scene') {
      const scenarioId = button.dataset.scenarioId;
      const input = document.querySelector(`[data-new-scene-name="${CSS.escape(scenarioId)}"]`);
      if (!input?.value.trim()) throw new Error('Scene Name is required.');
      await api(`/api/gm/scenarios/${encodeURIComponent(scenarioId)}/scenes`, { method: 'POST', body: JSON.stringify({ name: input.value }) });
      toast('Scene created.', 'success');
    } else if (action === 'save-scene') {
      const id = button.dataset.sceneId;
      const container = document.querySelector(`[data-scene-row="${CSS.escape(id)}"]`);
      await api(`/api/gm/scenes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('[data-scene-name]', container)?.value,
          status: $('[data-scene-status]', container)?.value,
          description: $('[data-scene-description]', container)?.value,
          gmNotes: $('[data-scene-notes]', container)?.value,
          mapName: $('[data-scene-map-name]', container)?.value,
          mapAssetRef: $('[data-scene-map-ref]', container)?.value,
          mapGmNotes: $('[data-scene-map-notes]', container)?.value
        })
      });
      toast('Scene updated.', 'success');
    } else if (action === 'add-encounter') {
      const sceneId = button.dataset.sceneId;
      const input = document.querySelector(`[data-new-encounter-name="${CSS.escape(sceneId)}"]`);
      if (!input?.value.trim()) throw new Error('Encounter Name is required.');
      await api(`/api/gm/scenes/${encodeURIComponent(sceneId)}/encounters`, { method: 'POST', body: JSON.stringify({ name: input.value }) });
      toast('Encounter created.', 'success');
    } else if (action === 'save-encounter') {
      const id = button.dataset.encounterId;
      const container = document.querySelector(`[data-encounter-row="${CSS.escape(id)}"]`);
      await api(`/api/gm/encounters/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('[data-encounter-name]', container)?.value,
          status: $('[data-encounter-status]', container)?.value,
          triggerNotes: $('[data-encounter-trigger]', container)?.value,
          gmNotes: $('[data-encounter-notes]', container)?.value,
          resolutionNotes: $('[data-encounter-resolution]', container)?.value
        })
      });
      toast('Encounter updated.', 'success');
    } else if (action === 'save-participants') {
      const encounterId = button.dataset.encounterId;
      const characterIds = $$(`[data-encounter-participant="${CSS.escape(encounterId)}"]:checked`).map(input => input.value);
      await api(`/api/gm/encounters/${encodeURIComponent(encounterId)}/participants`, {
        method: 'PUT',
        body: JSON.stringify({ characterIds })
      });
      toast('Encounter participants updated.', 'success');
    } else if (action === 'start-combat') {
      const encounterId = button.dataset.encounterId;
      await api(`/api/gm/encounters/${encodeURIComponent(encounterId)}/start-combat`, { method: 'POST', body: JSON.stringify({}) });
      toast('Encounter Combat started.', 'success');
      await loadStory({ quiet: true });
      $('#combat-side-link')?.click();
      return;
    }
    await loadStory({ quiet: true });
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

ensureStoryUi();

const content = $('#gm-content');
if (location.hash === '#story') {
  if (content && !content.classList.contains('hidden')) showStoryView();
  else if (content) {
    const observer = new MutationObserver(() => {
      if (!content.classList.contains('hidden')) {
        observer.disconnect();
        showStoryView();
      }
    });
    observer.observe(content, { attributes: true, attributeFilter: ['class'] });
  }
}
