"""Firefox clipboard regression. Start Vite :5174 and geckodriver :4444 first."""
import json
import time
import tempfile
from pathlib import Path
import urllib.request

BASE = 'http://127.0.0.1:4444'

def request(path, data=None, method=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None,
                                 headers={'Content-Type': 'application/json'}, method=method)
    with urllib.request.urlopen(req, timeout=60) as response:
        return json.load(response)['value']

profile_root = Path(__file__).resolve().parents[1] / '.tools/browser-regression'
profile_root.mkdir(parents=True, exist_ok=True)
profile = tempfile.mkdtemp(prefix='clipboard-', dir=profile_root)
session = request('/session', {'capabilities': {'alwaysMatch': {'browserName': 'firefox',
                  'moz:firefoxOptions': {'args': ['-headless', '-profile', profile]}}}})['sessionId']
BASE += '/session/' + session

def js(script):
    return request('/execute/sync', {'script': script, 'args': []})

def wait(script):
    for _ in range(100):
        if js('return ' + script):
            return
        time.sleep(.05)
    raise AssertionError(script)

def ctrl(key, shift=False):
    actions = [{'type': 'keyDown', 'value': '\ue009'}]
    if shift:
        actions.append({'type': 'keyDown', 'value': '\ue008'})
    actions.extend([{'type': 'keyDown', 'value': key}, {'type': 'keyUp', 'value': key}])
    if shift:
        actions.append({'type': 'keyUp', 'value': '\ue008'})
    actions.append({'type': 'keyUp', 'value': '\ue009'})
    request('/actions', {'actions': [{'type': 'key', 'id': 'keyboard', 'actions': actions}]})

try:
    request('/url', {'url': 'http://127.0.0.1:5174/'})
    wait('document.querySelector("main")')
    js('''localStorage.setItem('branchfold.tree.v1', JSON.stringify({version:1,nodes:[
      {id:'r',title:'Root',done:false,tools:['VSCode','Notion'],children:[{id:'c',title:'Child',done:false,children:[]}]},
      {id:'done',title:'Done branch',done:true,children:[{id:'d',title:'Finished',done:true,children:[]}]}
    ]}));''')
    request('/refresh', {})
    wait('document.querySelectorAll("[role=treeitem]").length === 3')
    assert js('return document.querySelector("[data-row-id=done]").getAttribute("aria-expanded")') == 'false'
    js('document.querySelector("[data-row-id=r]").focus()')
    ctrl('c')
    ctrl('v')
    wait('document.querySelectorAll("[role=treeitem]").length === 5')
    assert js('return document.querySelectorAll(".node .tool-badge").length') == 4
    ctrl('z')
    wait('document.querySelectorAll("[role=treeitem]").length === 3')
    js('document.querySelector("[data-row-id=r]").focus()')
    ctrl('x')
    wait('document.querySelectorAll("[role=treeitem]").length === 1')
    ctrl('v')
    wait('document.querySelectorAll("[role=treeitem]").length === 3')
    ctrl('z')
    wait('document.querySelectorAll("[role=treeitem]").length === 1')
    ctrl('z')
    wait('document.querySelector("[data-row-id=r]")')
    # The native text clipboard remains text-only while editing.
    js('document.querySelector("input[data-node-id=r]").click(); document.querySelector("input[data-node-id=r]").select()')
    ctrl('c')
    js('document.querySelector("input[data-node-id=c]").click(); document.querySelector("input[data-node-id=c]").select()')
    ctrl('v')
    wait('document.querySelector("input[data-node-id=c]").value === "Root"')
    print('PASS: Firefox native Ctrl+C/X/V/Z, subtree metadata, native text paste, and startup folding')
finally:
    request('', method='DELETE')
