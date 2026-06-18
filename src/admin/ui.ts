export const ADMIN_UI_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>API Gateway Admin</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; background:#0f1115; color:#e6e6e6; }
  header { display:flex; align-items:center; gap:16px; padding:14px 20px; background:#161a21; border-bottom:1px solid #232834; }
  header h1 { font-size:18px; margin:0; font-weight:600; }
  header .spacer { flex:1; }
  header input[type=password] { background:#0f1115; border:1px solid #2a313c; color:#e6e6e6; padding:7px 10px; border-radius:6px; width:240px; }
  header button, .btn { background:#2d6cdf; color:#fff; border:0; padding:7px 14px; border-radius:6px; cursor:pointer; font-size:13px; }
  header button:hover, .btn:hover { background:#1e5bbf; }
  .btn.secondary { background:#2a313c; } .btn.secondary:hover { background:#353d4a; }
  .btn.danger { background:#b3261e; } .btn.danger:hover { background:#8f1d17; }
  .btn.ok { background:#1f7a4d; } .btn.ok:hover { background:#195f3c; }
  nav { display:flex; gap:4px; padding:10px 20px; background:#12161c; border-bottom:1px solid #232834; }
  nav button { background:transparent; color:#9aa3af; border:0; padding:8px 14px; border-radius:6px; cursor:pointer; font-size:13px; }
  nav button.active { background:#1f2937; color:#fff; }
  main { padding:20px; max-width:1200px; margin:0 auto; }
  .panel { display:none; } .panel.active { display:block; }
  table { width:100%; border-collapse:collapse; background:#161a21; border-radius:8px; overflow:hidden; }
  th, td { padding:9px 12px; text-align:left; border-bottom:1px solid #232834; font-size:13px; vertical-align:top; }
  th { background:#1c2129; color:#9aa3af; font-weight:600; }
  tr:last-child td { border-bottom:0; }
  code, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
  .grid { display:grid; grid-template-columns: 1fr 1fr; gap:16px; }
  .card { background:#161a21; border:1px solid #232834; border-radius:8px; padding:16px; }
  .card h3 { margin:0 0 12px; font-size:14px; color:#cfd6df; }
  label { display:block; font-size:12px; color:#9aa3af; margin:8px 0 4px; }
  input[type=text], input[type=number], select { width:100%; background:#0f1115; border:1px solid #2a313c; color:#e6e6e6; padding:7px 10px; border-radius:6px; font-size:13px; }
  .row { display:flex; gap:8px; align-items:center; }
  .row > * { flex:1; }
  .pill { display:inline-block; padding:2px 8px; border-radius:10px; font-size:11px; }
  .pill.on { background:#13351f; color:#56d08b; } .pill.off { background:#3a2326; color:#e07070; }
  .stat { display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid #232834; font-size:13px; }
  .stat:last-child { border:0; }
  .stat b { color:#fff; }
  #toast { position:fixed; bottom:20px; right:20px; background:#1f7a4d; color:#fff; padding:10px 16px; border-radius:8px; display:none; }
  .log { font-family: ui-monospace, Menlo, Consolas, monospace; font-size:12px; }
  .log .st2 { color:#56d08b; } .log .st4 { color:#e0c070; } .log .st5 { color:#e07070; } .log .st429 { color:#e0c070; }
  a { color:#6fb4ff; }
</style>
</head>
<body>
<header>
  <h1>API Gateway Admin</h1>
  <div class="spacer"></div>
  <input id="token" type="password" placeholder="Admin token" />
  <button id="saveToken" class="btn secondary">Save token</button>
</header>
<nav>
  <button data-tab="routes" class="active">Routes</button>
  <button data-tab="keys">API Keys</button>
  <button data-tab="logs">Logs</button>
  <button data-tab="stats">Stats</button>
</nav>
<main>
  <section id="panel-routes" class="panel active">
    <div class="grid">
      <div class="card">
        <h3 id="routeFormTitle">Add route</h3>
        <input type="hidden" id="r_editId" />
        <label>Route ID</label><input id="r_id" type="text" placeholder="users-api" />
        <label>Path prefix</label><input id="r_prefix" type="text" placeholder="/api/users" />
        <label>Methods (comma separated)</label><input id="r_methods" type="text" placeholder="GET,POST,PUT,DELETE" />
        <label>Upstream URL</label><input id="r_upstream" type="text" placeholder="http://localhost:9001" />
        <div class="row">
          <div><label>Strip prefix</label><select id="r_strip"><option value="true">true</option><option value="false">false</option></select></div>
          <div><label>Auth required</label><select id="r_auth"><option value="true">true</option><option value="false">false</option></select></div>
        </div>
        <div class="row">
          <div><label>Rate limit</label><select id="r_rl"><option value="true">enabled</option><option value="false">disabled</option></select></div>
          <div><label>Req / min</label><input id="r_rpm" type="number" value="60" /></div>
        </div>
        <div class="row">
          <div><label>Cache</label><select id="r_cache"><option value="true">enabled</option><option value="false">disabled</option></select></div>
          <div><label>Cache TTL (s)</label><input id="r_ttl" type="number" value="30" /></div>
        </div>
        <label>Cache methods</label><input id="r_cacheMethods" type="text" value="GET" />
        <div class="row" style="margin-top:12px;">
          <button id="r_submit" class="btn">Save route</button>
          <button id="r_reset" class="btn secondary">Reset form</button>
        </div>
      </div>
      <div class="card">
        <h3>Configured routes</h3>
        <table id="routesTable"><thead><tr><th>ID</th><th>Match</th><th>Upstream</th><th>Auth</th><th>Limit</th><th>Cache</th><th>Actions</th></tr></thead><tbody></tbody></table>
      </div>
    </div>
  </section>

  <section id="panel-keys" class="panel">
    <div class="grid">
      <div class="card">
        <h3>Add API key</h3>
        <label>Key</label><input id="k_key" type="text" placeholder="gw_key_xxx" />
        <label>Caller</label><input id="k_caller" type="text" placeholder="mobile-app" />
        <button id="k_submit" class="btn" style="margin-top:12px;">Add key</button>
      </div>
      <div class="card">
        <h3>API keys</h3>
        <table id="keysTable"><thead><tr><th>Key</th><th>Caller</th><th>Status</th><th>Actions</th></tr></thead><tbody></tbody></table>
      </div>
    </div>
  </section>

  <section id="panel-logs" class="panel">
    <div class="card">
      <h3>Recent requests <button id="refreshLogs" class="btn secondary" style="float:right;">Refresh</button></h3>
      <table id="logsTable"><thead><tr><th>Time</th><th>Caller</th><th>Method</th><th>Path</th><th>Route</th><th>Status</th><th>Cache</th><th>Duration</th></tr></thead><tbody></tbody></table>
    </div>
  </section>

  <section id="panel-stats" class="panel">
    <div class="grid">
      <div class="card"><h3>Overview</h3><div id="statsOverview"></div></div>
      <div class="card"><h3>Cache <button id="clearCache" class="btn danger" style="float:right;">Clear cache</button></h3><div id="statsCache"></div></div>
    </div>
    <div class="card" style="margin-top:16px;"><h3>Rate limit buckets</h3><table id="limitsTable"><thead><tr><th>Route</th><th>Identifier</th><th>Tokens</th><th>Capacity</th><th>Last access</th></tr></thead><tbody></tbody></table></div>
  </section>
</main>
<div id="toast"></div>

<script>
(function(){
  var TOKEN_KEY = 'gw_admin_token';
  var tokenInput = document.getElementById('token');
  tokenInput.value = localStorage.getItem(TOKEN_KEY) || '';
  document.getElementById('saveToken').onclick = function(){ localStorage.setItem(TOKEN_KEY, tokenInput.value); toast('Token saved'); };
  function token(){ return tokenInput.value; }

  function toast(msg){ var t=document.getElementById('toast'); t.textContent=msg; t.style.display='block'; setTimeout(function(){ t.style.display='none'; },1800); }

  function api(path, opts){
    opts = opts || {};
    var headers = { 'content-type':'application/json' };
    if(token()) headers['authorization'] = 'Bearer ' + token();
    return fetch(path, { method: opts.method||'GET', headers: headers, body: opts.body? JSON.stringify(opts.body): undefined })
      .then(function(res){
        if(res.status===401){ toast('Unauthorized - check admin token'); return Promise.reject(new Error('unauthorized')); }
        return res.text().then(function(txt){ var d=null; try{ d=txt?JSON.parse(txt):null; }catch(e){ d={raw:txt}; } if(!res.ok){ return Promise.reject(new Error((d&&d.error)||('HTTP '+res.status))); } return d; });
      });
  }

  // tabs
  var logTimer=null;
  document.querySelectorAll('nav button').forEach(function(btn){
    btn.onclick = function(){
      document.querySelectorAll('nav button').forEach(function(b){ b.classList.remove('active'); });
      btn.classList.add('active');
      document.querySelectorAll('.panel').forEach(function(p){ p.classList.remove('active'); });
      document.getElementById('panel-'+btn.dataset.tab).classList.add('active');
      if(btn.dataset.tab==='logs'){ loadLogs(); startLogTimer(); } else { stopLogTimer(); }
      if(btn.dataset.tab==='stats'){ loadStats(); }
      if(btn.dataset.tab==='routes'){ loadRoutes(); }
      if(btn.dataset.tab==='keys'){ loadKeys(); }
    };
  });

  function el(tag, txt){ var n=document.createElement(tag); if(txt!=null) n.textContent=txt; return n; }
  function clearBody(tableId){ var tb=document.querySelector('#'+tableId+' tbody'); while(tb.firstChild) tb.removeChild(tb.firstChild); return tb; }

  // ---------- Routes ----------
  function boolStr(v){ return v? 'true':'false'; }
  function loadRoutes(){
    api('api/routes').then(function(routes){
      var tb=clearBody('routesTable');
      routes.forEach(function(r){
        var tr=document.createElement('tr');
        tr.appendChild(el('td', r.id));
        tr.appendChild(el('td', r.match.pathPrefix + (r.match.methods&&r.match.methods.length? ' ['+r.match.methods.join(',')+']' : '')));
        tr.appendChild(el('td', r.upstream.url + (r.upstream.stripPrefix? ' (strip)':'')));
        tr.appendChild(el('td', r.auth.required? 'yes':'no'));
        tr.appendChild(el('td', r.rateLimit.enabled? r.rateLimit.requestsPerMinute+'/min':'-'));
        tr.appendChild(el('td', r.cache.enabled? r.cache.ttlSeconds+'s':'-'));
        var actions=el('td');
        var editBtn=document.createElement('button'); editBtn.className='btn secondary'; editBtn.textContent='Edit';
        editBtn.onclick=function(){ fillRouteForm(r); };
        var delBtn=document.createElement('button'); delBtn.className='btn danger'; delBtn.textContent='Delete';
        delBtn.onclick=function(){ if(confirm('Delete route '+r.id+'?')) api('api/routes/'+encodeURIComponent(r.id),{method:'DELETE'}).then(function(){ toast('Deleted'); loadRoutes(); }); };
        actions.appendChild(editBtn); actions.appendChild(document.createTextNode(' ')); actions.appendChild(delBtn);
        tr.appendChild(actions);
        tb.appendChild(tr);
      });
    }).catch(function(){});
  }
  function fillRouteForm(r){
    document.getElementById('r_editId').value=r.id;
    document.getElementById('r_id').value=r.id;
    document.getElementById('r_prefix').value=r.match.pathPrefix;
    document.getElementById('r_methods').value=(r.match.methods||[]).join(',');
    document.getElementById('r_upstream').value=r.upstream.url;
    document.getElementById('r_strip').value=boolStr(r.upstream.stripPrefix);
    document.getElementById('r_auth').value=boolStr(r.auth.required);
    document.getElementById('r_rl').value=boolStr(r.rateLimit.enabled);
    document.getElementById('r_rpm').value=r.rateLimit.requestsPerMinute;
    document.getElementById('r_cache').value=boolStr(r.cache.enabled);
    document.getElementById('r_ttl').value=r.cache.ttlSeconds;
    document.getElementById('r_cacheMethods').value=(r.cache.methods||['GET']).join(',');
    document.getElementById('routeFormTitle').textContent='Edit route: '+r.id;
  }
  function readRouteForm(){
    var methods=document.getElementById('r_methods').value.split(',').map(function(s){return s.trim();}).filter(Boolean);
    var cm=document.getElementById('r_cacheMethods').value.split(',').map(function(s){return s.trim();}).filter(Boolean);
    return {
      id: document.getElementById('r_id').value.trim(),
      match: { pathPrefix: document.getElementById('r_prefix').value.trim(), methods: methods },
      upstream: { url: document.getElementById('r_upstream').value.trim(), stripPrefix: document.getElementById('r_strip').value==='true' },
      auth: { required: document.getElementById('r_auth').value==='true' },
      rateLimit: { enabled: document.getElementById('r_rl').value==='true', requestsPerMinute: parseInt(document.getElementById('r_rpm').value||'60',10) },
      cache: { enabled: document.getElementById('r_cache').value==='true', ttlSeconds: parseInt(document.getElementById('r_ttl').value||'30',10), methods: cm }
    };
  }
  document.getElementById('r_submit').onclick=function(){
    var body=readRouteForm();
    if(!body.id || !body.match.pathPrefix || !body.upstream.url){ toast('id, pathPrefix and upstream.url are required'); return; }
    var editId=document.getElementById('r_editId').value;
    var p = editId? api('api/routes/'+encodeURIComponent(body.id),{method:'PUT',body:body}) : api('api/routes',{method:'POST',body:body});
    p.then(function(){ toast(editId?'Updated':'Created'); resetRouteForm(); loadRoutes(); }).catch(function(e){ toast(e.message); });
  };
  function resetRouteForm(){
    document.getElementById('r_editId').value='';
    document.getElementById('r_id').value=''; document.getElementById('r_prefix').value=''; document.getElementById('r_methods').value='';
    document.getElementById('r_upstream').value=''; document.getElementById('r_cacheMethods').value='GET';
    document.getElementById('routeFormTitle').textContent='Add route';
  }
  document.getElementById('r_reset').onclick=resetRouteForm;

  // ---------- Keys ----------
  function loadKeys(){
    api('api/keys').then(function(keys){
      var tb=clearBody('keysTable');
      keys.forEach(function(k){
        var tr=document.createElement('tr');
        tr.appendChild(el('td', k.key));
        tr.appendChild(el('td', k.caller));
        var stCell=el('td'); var pill=document.createElement('span'); pill.className='pill '+(k.revoked?'off':'on'); pill.textContent=k.revoked?'revoked':'active'; stCell.appendChild(pill); tr.appendChild(stCell);
        var actions=el('td');
        var revBtn=document.createElement('button'); revBtn.textContent=k.revoked?'Restore':'Revoke'; revBtn.className='btn '+(k.revoked?'ok':'danger');
        revBtn.onclick=function(){ api('api/keys/'+encodeURIComponent(k.key)+'/'+(k.revoked?'restore':'revoke'),{method:'POST'}).then(function(){ toast('Updated'); loadKeys(); }); };
        var delBtn=document.createElement('button'); delBtn.className='btn secondary'; delBtn.textContent='Delete';
        delBtn.onclick=function(){ if(confirm('Delete key '+k.key+'?')) api('api/keys/'+encodeURIComponent(k.key),{method:'DELETE'}).then(function(){ toast('Deleted'); loadKeys(); }); };
        actions.appendChild(revBtn); actions.appendChild(document.createTextNode(' ')); actions.appendChild(delBtn);
        tr.appendChild(actions);
        tb.appendChild(tr);
      });
    }).catch(function(){});
  }
  document.getElementById('k_submit').onclick=function(){
    var key=document.getElementById('k_key').value.trim(); var caller=document.getElementById('k_caller').value.trim();
    if(!key||!caller){ toast('key and caller required'); return; }
    api('api/keys',{method:'POST',body:{key:key,caller:caller,revoked:false}}).then(function(){ toast('Created'); document.getElementById('k_key').value=''; document.getElementById('k_caller').value=''; loadKeys(); }).catch(function(e){ toast(e.message); });
  };

  // ---------- Logs ----------
  function loadLogs(){
    api('api/logs?limit=100').then(function(logs){
      var tb=clearBody('logsTable');
      logs.forEach(function(l){
        var tr=document.createElement('tr');
        tr.appendChild(el('td', (l.timestamp||'').replace('T',' ').replace(/\..*/,'')));
        tr.appendChild(el('td', l.caller));
        tr.appendChild(el('td', l.method));
        tr.appendChild(el('td', l.path));
        tr.appendChild(el('td', l.routeId||'-'));
        var stc=el('td', l.status); var cls='st'+String(l.status).charAt(0); if(l.status===429) cls='st429'; stc.className=cls; tr.appendChild(stc);
        tr.appendChild(el('td', l.cacheStatus||'-'));
        tr.appendChild(el('td', l.durationMs+'ms'));
        tb.appendChild(tr);
      });
    }).catch(function(){});
  }
  function startLogTimer(){ stopLogTimer(); logTimer=setInterval(loadLogs,3000); }
  function stopLogTimer(){ if(logTimer){ clearInterval(logTimer); logTimer=null; } }
  document.getElementById('refreshLogs').onclick=loadLogs;

  // ---------- Stats ----------
  function statRow(label,val){ var d=el('div',''); d.className='stat'; d.appendChild(el('span',label)); d.appendChild(el('b',String(val))); return d; }
  function loadStats(){
    api('api/stats').then(function(s){
      var ov=document.getElementById('statsOverview'); ov.innerHTML='';
      ov.appendChild(statRow('Uptime (s)', s.uptimeSeconds));
      ov.appendChild(statRow('Routes', s.routes));
      ov.appendChild(statRow('API keys', s.apiKeys));
      ov.appendChild(statRow('Active keys', s.activeKeys));
      ov.appendChild(statRow('Rate limit buckets', s.rateLimitBuckets));
      var c=document.getElementById('statsCache'); c.innerHTML='';
      c.appendChild(statRow('Entries', s.cache.entries));
      c.appendChild(statRow('Hits', s.cache.hits));
      c.appendChild(statRow('Misses', s.cache.misses));
      c.appendChild(statRow('Stored', s.cache.stored));
    }).catch(function(){});
    api('api/limits').then(function(rows){
      var tb=clearBody('limitsTable');
      rows.forEach(function(b){
        var tr=document.createElement('tr');
        tr.appendChild(el('td', b.routeId));
        tr.appendChild(el('td', b.identifier));
        tr.appendChild(el('td', Math.floor(b.tokens)));
        tr.appendChild(el('td', b.capacity));
        tr.appendChild(el('td', new Date(b.lastAccess).toLocaleTimeString()));
        tb.appendChild(tr);
      });
    }).catch(function(){});
  }
  document.getElementById('clearCache').onclick=function(){ api('api/cache',{method:'DELETE'}).then(function(){ toast('Cache cleared'); loadStats(); }); };

  loadRoutes();
})();
</script>
</body>
</html>`;
