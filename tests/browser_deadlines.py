"""Deadline wave layout regression; requires Vite :5174 and geckodriver :4444."""
import base64
import json
import tempfile
import time
from pathlib import Path
import urllib.request

BASE = 'http://127.0.0.1:4444'
def request(path, data=None, method=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None,
                                 headers={'Content-Type': 'application/json'}, method=method)
    with urllib.request.urlopen(req, timeout=60) as response:
        return json.load(response)['value']
root = Path(__file__).resolve().parents[1] / '.tools/browser-regression'
root.mkdir(parents=True, exist_ok=True)
profile = tempfile.mkdtemp(prefix='deadlines-', dir=root)
session = request('/session', {'capabilities': {'alwaysMatch': {'browserName': 'firefox', 'moz:firefoxOptions': {'args': ['-headless', '-profile', profile]}}}})['sessionId']
BASE += '/session/' + session

def js(script):
    return request('/execute/sync', {'script': script, 'args': []})
def wait(script):
    for _ in range(100):
        if js('return ' + script):
            return
        time.sleep(.05)
    raise AssertionError(script)
def aligned():
    # Small per-wave offsets separate flames occupying the same date.
    assert js('''return [...document.querySelectorAll('[data-wave-row]')].every(flame => {
      const row = document.querySelector('[data-row-id="'+flame.dataset.waveRow+'"]');
      const a = flame.getBoundingClientRect(), b = row.getBoundingClientRect();
      return Math.abs(a.y+a.height/2-b.y-b.height/2) <= 7.1;
    })''')
try:
    request('/window/rect', {'width': 1440, 'height': 1000})
    request('/url', {'url': 'http://127.0.0.1:5174/'})
    wait('document.querySelector("main")')
    js('''localStorage.setItem('branchfold.tree.v1', JSON.stringify({version:1,nodes:[
      {id:'r',title:'Project',deadline:'2026-11-30',done:false,children:[
        {id:'a',title:'Task A',tool:'VSCode',deadline:'2026-11-20',done:false,children:[{id:'d',title:'Detail',done:false,children:[]}]},
        {id:'b',title:'Task B',deadline:'2026-12-05',done:false,children:[]},
        {id:'c',title:'Task C',done:false,children:[]}]}]}));''')
    request('/refresh', {})
    wait('document.querySelectorAll("[data-row-id]").length === 5')
    js("[...document.querySelectorAll('button')].find(b=>b.textContent==='Deadline').click()")
    wait('document.querySelectorAll(".deadline-wave").length === 3 && document.querySelectorAll(".flame-segment").length === 8')
    aligned()
    assert js('''const x = id => document.querySelector('[data-wave-id='+id+'] button').getBoundingClientRect().x; return x('a') < x('r') && x('r') < x('b')''')
    (root / 'deadlines.png').write_bytes(base64.b64decode(request('/screenshot')))
    js("document.documentElement.dataset.theme = 'dark'")
    aligned()
    (root / 'deadlines-dark.png').write_bytes(base64.b64decode(request('/screenshot')))
    js("document.documentElement.dataset.theme = 'light'")
    js("document.querySelector('[data-row-id=a] .node-control').click()")
    wait('document.querySelectorAll("[data-row-id]").length === 4')
    aligned()
    js("document.querySelector('[data-row-id=a] .node-control').click()")
    wait('document.querySelectorAll("[data-row-id]").length === 5')
    aligned()
    js("document.querySelector('[data-row-id=b]').focus(); document.querySelector('[data-row-id=b]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',ctrlKey:true,bubbles:true}))")
    wait('document.querySelector("[data-row-id=b]").getAttribute("aria-level") === "3"')
    wait('document.querySelectorAll("[data-wave-id=a] .flame-segment").length === 3')
    aligned()
    js("document.querySelector('[data-row-id=a]').focus(); document.querySelector('[data-row-id=a]').dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true}))")
    wait('document.querySelectorAll(".deadline-wave").length === 1')
    aligned()
    js("[...document.querySelectorAll('button')].find(b=>b.textContent==='Undo').click()")
    wait('document.querySelectorAll(".deadline-wave").length === 3')
    aligned()
    js("[...document.querySelectorAll('button')].find(b=>b.textContent==='Undo').click()")
    wait('document.querySelector("[data-row-id=b]").getAttribute("aria-level") === "2"')
    js("document.querySelector('[aria-label=\"Add child to Task A\"]').click()")
    wait('document.querySelectorAll("[data-row-id]").length === 6')
    aligned()
    js("[...document.querySelectorAll('button')].find(b=>b.textContent==='Undo').click()")
    wait('document.querySelectorAll("[data-row-id]").length === 5')
    aligned()
    js("document.querySelector('[data-row-id=b] .actions-trigger').click()")
    wait('document.querySelector(".row-shell.revealed input[type=date]")')
    time.sleep(.3)
    assert js("return document.querySelector('.row-shell.revealed input[type=date]').getBoundingClientRect().left >= document.querySelector('.row-shell.revealed .action-panel').getBoundingClientRect().left")
    js('''const input=document.querySelector('.row-shell.revealed input[type=date]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2026-11-18'); input.dispatchEvent(new Event('input',{bubbles:true})); input.dispatchEvent(new Event('change',{bubbles:true}));''')
    wait('document.querySelector("[data-wave-id=b]").dataset.date === "2026-11-18"')
    aligned()
    request('/refresh', {})
    wait("document.querySelector('[aria-label=\"Deadline for Task B\"]')?.value === '2026-11-18'")
    js("[...document.querySelectorAll('button')].find(b=>b.textContent==='Deadline').click()")
    wait('document.querySelectorAll(".flame-segment").length === 8')
    request('/window/rect', {'width': 600, 'height': 900})
    time.sleep(.2)
    aligned()
    print('PASS: three waves, shared temporal positions, fold/expand/move/delete/insert alignment, date editing, reload, narrow layout')
finally:
    request('', method='DELETE')
