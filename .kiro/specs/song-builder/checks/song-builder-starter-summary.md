# Song builder look checks, starter loaded

Record: columbia-14093-d-down-home-blues, after "Summon a starter". Pass means: no horizontal page overflow (scrollWidth <= clientWidth), every visible control in the named panels at least 44 x 44 px, the named panels visible, and at 360 px wide the Patch select inside its part and the Melodic_Roll scroll box (overflow-x auto) no wider than its card.

| Shot | Viewport | scrollWidth / clientWidth | Smallest control | Panels visible | Fit | Result |
| --- | --- | --- | --- | --- | --- | --- |
| synths | 1280x800 | 1280 / 1280 | 105x44 (Duplicate) | .ss:yes .sp:yes .patchbar[aria-label='Patch']:yes .mr:yes | select true, roll true, scrolls true | pass |
| dance | 1280x800 | 1280 / 1280 | 105x44 (Play song) | .dc:yes | n/a | pass |
| browser | 1280x800 | 1280 / 1280 | 122x44 (Candle Stub) | dialog.pbr[open]:yes | n/a | pass |
| synths | 768x1024 | 768 / 768 | 105x44 (Duplicate) | .ss:yes .sp:yes .patchbar[aria-label='Patch']:yes .mr:yes | select true, roll true, scrolls true | pass |
| dance | 768x1024 | 768 / 768 | 105x44 (Play song) | .dc:yes | n/a | pass |
| browser | 768x1024 | 768 / 768 | 122x44 (Candle Stub) | dialog.pbr[open]:yes | n/a | pass |
| synths | 360x780 | 360 / 360 | 105x44 (Duplicate) | .ss:yes .sp:yes .patchbar[aria-label='Patch']:yes .mr:yes | select true, roll true, scrolls true | pass |
| dance | 360x780 | 360 / 360 | 105x44 (Play song) | .dc:yes | n/a | pass |
| browser | 360x780 | 360 / 360 | 122x44 (Candle Stub) | dialog.pbr[open]:yes | n/a | pass |

Overall: pass
