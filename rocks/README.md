# Rocks and Minerals

[Play online](https://rockbowl.onrender.com/). Choose **New Room** on your phone or computer. Leave the name blank to create a random room, or enter a name and choose **Create or Join**. For example, “Quartz Club” opens the room named `quartz-club`. You can also paste a room link.

Use **Copy Room Link** to invite others. After a question starts, you can still copy the link from the arrow beside **New Room**. Anyone who knows the same name or link can enter, see recent answers and chat. Use a nickname. The first player hosts. Room settings and scores are separate, while your played questions follow you across rooms in the same browser.

* Press **Space** to start or buzz and **Enter** to answer.
* Press **J**, **N** or **S** to skip or advance. **P** or **R** pauses or resumes. **/** or **C** opens chat.
* Between questions you can use the Test menu to choose **All Scioly tests** (1,118 questions), **All Practice variations** (3,882 questions), **All Protobowl** (315 tossups) or a single set. Choose **All** to mix all three collections. The Category menu narrows any selection. Each player gets one attempt by default. The room host can enable multiple buzzes. Correct answers earn 10 points, and a miss costs 5. Other players can buzz after a miss.
* When a filter runs out, **Next** continues with all unplayed questions. You can also select another test or category first.
* Your browser saves your public nickname, played list and host preferences in first-party cookies for up to a year. Display options, sounds and bookmarks use local storage. Creating a room uses your defaults. Joining an existing room keeps its settings. Clear site data to remove the browser copies.
* Skips and timeouts also remove the question. Filters share the same pool. Only an explicit practice reset starts a fresh deck.

## Run the fork

Use Node 22. Run **npm start** at the repository root and open [a local room](http://localhost:5566/). The Rocks and Minerals server uses built-in Node modules and does not require the older dependencies. Run **npm test** to check the bank and room logic.

The single source of questions is [server/rocks.jsonl](../server/rocks.jsonl). Each entry contains the tournament, season, item, category, question and accepted answers. The [source list](SOURCES.md) lists Scioly adaptations, original variations and archived Protobowl tossups. The prefix `pb` identifies a Protobowl tournament and year. Each tossup retains its original Protobowl ID and QANTA record number. The 44 tests span seven seasons of the SciOly Test Bank. The prefix `rb` identifies practice sets. Their year indicates the practice edition. The original exams and answer keys are excluded. Keep the identifiers in [bank/order.json](bank/order.json) in their original order and append new IDs when expanding the deck.

* [server/remote.js](../server/remote.js) implements the original question callbacks. That interface has a single shared played list. The web room additionally tracks each player and room separately.
* **npm run export:rocks** generates a compatible offline question file from the same 5,315 entries.
* Each of the 90 specimen items has a written identification clue. When ROCKS_PHOTOS points to the matching photo directory, that same ID displays the photo and its shorter prompt instead. The live deployment supplies the photos separately. No exam folders or Drive URLs are required to play.
* The deployed server keeps room scores and chat in memory. A first-party cookie remembers played questions in the same browser after a restart. The local server saves progress in the ignored rocks/.state directory.

## Original client

The room uses the [Protobowl](https://github.com/neotenic/protobowl) client from commit 300633f. Its Jade template, Bootstrap and Less styles, CoffeeScript timer, question cards, scoreboard and controls are compiled from the client directory. The page title is Rockbowl. The original Protobowl wordmark, favicon, touch icons and buzz sound are included. The local Font Awesome files come from the [stylesheet referenced by the upstream template](https://netdna.bootstrapcdn.com/font-awesome/3.1.1/css/font-awesome.css).

The browser adapter in [live.js](live.js) connects that interface to the Rocks server. The test selector replaces the difficulty selector. The star saves a completed question on this device. The New Room menu has links to bookmarks and a copy-link action. Hosted accounts, administrative tools, the legacy offline database and third-party analytics are excluded.

Use **npm run build:client** at the repository root after changing the client. This installs the pinned build tools in rocks/build and regenerates rocks/public. The server uses the generated files and requires no build dependencies. See the original [license notice](../LICENSE). Credit for test materials and specimen photos belongs to their original authors.
