# Rocks and Minerals

[Play a new room](https://scioly-rocks-quiz.onrender.com/) or open the same room link on two devices. Anyone with the room link can join, see recent answers and chat. Use a nickname.

* Press **Space** to start or buzz and **Enter** to answer.
* Press **J**, **N** or **S** to skip or advance. **P** or **R** pauses or resumes. **/** or **C** opens chat.
* Pick a category or one of the 31 tests between questions. Each player gets one attempt. Correct answers earn 10 points, and a miss costs 5. Other players can buzz after a miss.
* Skips and timeouts also remove the question. Filters share the same pool. Only an explicit practice reset starts a fresh deck.

## Run the fork

Use Node 22. Run **npm start** at the repository root and open [a local room](http://localhost:5566/). The Rocks and Minerals server uses built-in Node modules and does not require the older dependencies. Run **npm test** to check the bank and room logic.

The single source of questions is [server/rocks.jsonl](../server/rocks.jsonl). Each entry contains the tournament, season, item, category, question and accepted answers. These short-answer adaptations cover seven seasons of the SciOly Test Bank. The original exams and answer keys are excluded. Keep the identifiers in [bank/order.json](bank/order.json) in their original order and append new IDs when expanding the deck.

* [server/remote.js](../server/remote.js) implements the original question callbacks. That interface has a single shared played list. The web room additionally tracks each player and room separately.
* **npm run export:rocks** generates a compatible offline question file from the same 500 entries.
* Each of the 90 specimen items has a written identification clue. When ROCKS_PHOTOS points to the matching photo directory, that same ID displays the photo and its shorter prompt instead. The live deployment supplies the photos separately. No exam folders or Drive URLs are required to play.
* The deployed server keeps room scores and chat in memory. A first-party cookie remembers played questions in the same browser after a restart. The local server saves progress in the ignored rocks/.state directory.

This is an independent Science Olympiad practice project based on [neotenic/protobowl](https://github.com/neotenic/protobowl). The rooms use their own client and server. The upstream client remains unchanged. See the original [license notice](../LICENSE). Credit for test materials and specimen photos belongs to their original authors.
