"""Firefox child-creation shortcut regression. Start Vite :5174 and geckodriver :4444 first."""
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
profile = tempfile.mkdtemp(prefix='children-', dir=profile_root)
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

try:
    request('/url', {'url': 'http://127.0.0.1:5174/'})
    wait('document.querySelector("main")')
    for edit in [False, True]:
        for last in [False, True]:
            js("localStorage.setItem('branchfold.tree.v1', JSON.stringify({version:1,nodes:[{id:'r',title:'Root',deadline:'bad',tool:'VSCode',done:false,children:[{id:'a',title:'Existing',done:false,children:[]}]}]}))")
            request('/refresh', {})
            wait('document.querySelector("[data-row-id=r]")')
            js("document.querySelector('[data-row-id=r]" + (" input" if edit else "") + "')." + ("click()" if edit else "focus()"))
            modifiers = (['\ue009'] if edit else []) + (['\ue00a'] if last else [])
            key = '\ue007' if edit else 'c'
            actions = [{'type':'keyDown','value': m} for m in modifiers]
            actions += [{'type':'keyDown','value':key}, {'type':'keyUp','value':key}]
            actions += [{'type':'keyUp','value':m} for m in reversed(modifiers)]
            request('/actions', {'actions':[{'type':'key','id':'keyboard','actions':actions}]})
            wait('document.querySelectorAll("[data-row-id]").length === 3')
            assert js("return JSON.parse(localStorage.getItem('branchfold.tree.v1')).nodes[0].children.map(n=>n.title)") == (['Existing',''] if last else ['', 'Existing'])
            assert js("return document.activeElement.matches('input.title') && !document.activeElement.readOnly")
            assert js("return !document.querySelector('.deadline-panel, input[type=date]')")
    print('PASS: native Ctrl+Enter, Ctrl+Alt+Enter, C and Alt+C insert in the requested order and focus the new title')
finally:
    request('', method='DELETE')
