# song-sharing: notes

- song-timing part 3: R4's Scene name rule now keeps a fixed form name (Intro, Verse, Chorus, Break, `FORM_SCENE_NAMES`) and gives any other name its letter; `sharedProject.test.ts` now expects Verse to stay Verse, and P120 draws Scene free text from outside that list and gains a property for the kept names.
- song-timing part 5: Share now sends the Project with the table's live tempo (`projectWithLiveTempo`, the file export's helper), so a song shared at 118 is stored at 118; the séance wiring regex in `ShareControl.test.tsx` now expects that helper.
