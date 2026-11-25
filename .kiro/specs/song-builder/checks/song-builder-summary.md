# Song builder look checks

Record: columbia-14093-d-down-home-blues. Pass means: no horizontal page overflow (scrollWidth <= clientWidth), every visible control at least 44 x 44 px, and the named panels visible.

| Shot | Viewport | scrollWidth / clientWidth | Smallest control | Panels visible | Result |
| --- | --- | --- | --- | --- | --- |
| synths | 1280x800 | 1280 / 1280 | 105x44 (Duplicate) | .ss:yes .sp:yes .mr:yes | pass |
| dance | 1280x800 | 1280 / 1280 | 105x44 (Play song) | .dc:yes .dc-row:yes | pass |
| bounce | 1280x800 | 1280 / 1280 | 273x44 (Yes, I'll use these in the US) | dialog.confirm-us[open]:yes | pass |
| synths | 768x1024 | 768 / 768 | 105x44 (Duplicate) | .ss:yes .sp:yes .mr:yes | pass |
| dance | 768x1024 | 768 / 768 | 105x44 (Play song) | .dc:yes .dc-row:yes | pass |
| bounce | 768x1024 | 768 / 768 | 273x44 (Yes, I'll use these in the US) | dialog.confirm-us[open]:yes | pass |
| synths | 360x780 | 360 / 360 | 105x44 (Duplicate) | .ss:yes .sp:yes .mr:yes | pass |
| dance | 360x780 | 360 / 360 | 105x44 (Play song) | .dc:yes .dc-row:yes | pass |
| bounce | 360x780 | 360 / 360 | 270x44 (Not now) | dialog.confirm-us[open]:yes | pass |

Overall: pass
