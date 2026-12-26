<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img src="assets/logo.png" alt="SidSatchel" width="400">
  </picture>
</p>

<p align="center">
  <strong>Your Canvas courses, saved to your computer.</strong><br>
  A free browser extension that saves the Canvas LMS courses you can already open, so you can click through them without the internet.
</p>

<p align="center">
  <a href="https://github.com/SidEra-Labs-HQ/sidsatchel/releases/latest"><img src="https://img.shields.io/github/v/release/SidEra-Labs-HQ/sidsatchel?label=download" alt="Download"></a>
  <a href="https://github.com/SidEra-Labs-HQ/sidsatchel/actions/workflows/ci.yml"><img src="https://github.com/SidEra-Labs-HQ/sidsatchel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

---

SidSatchel opens your Canvas pages one by one and saves each as it looks on screen: dashboard, course home, modules, assignments, grades, discussions and the rest of the course menu. It downloads the original files too, including the work you handed in. You get a zip in Downloads. Extract it, open `index.html`, and the links go to your saved pages.

It works in Brave, Chrome and Edge. There is no account, no server and no API key.

## Install

It is not in the Chrome Web Store, so you add it by hand once.

1. **[Download `sidsatchel.zip`](https://github.com/SidEra-Labs-HQ/sidsatchel/releases/latest/download/sidsatchel.zip)**, right-click it and pick **Extract All**. Keep the extracted folder, because the browser runs the extension from there.
2. Open the extensions page: type `brave://extensions`, `chrome://extensions` or `edge://extensions` in the address bar.
3. Turn on **Developer mode**. In Edge the switch is on the left.
4. Click **Load unpacked** and pick the `sidsatchel` folder that has `manifest.json` inside.

<p align="center"><img src="assets/setup.svg" alt="Drawing of the extensions page: first turn on Developer mode at the top right, then click Load unpacked at the top left" width="760"></p>

The browser may warn that it can't verify the extension. It shows this for extensions that don't come from its store.

## Save your courses

**1. Sign in to Canvas** as usual, then click the SidSatchel icon (it may be behind the puzzle-piece button). Check the address, click **Show my courses**, and allow access when the browser asks.

<p align="center"><img src="assets/connect.png" alt="SidSatchel asking for a Canvas address" width="480"></p>

**2. Tick your courses and press Copy.** Try one small course first.

<p align="center"><img src="assets/choose.png" alt="A list of courses with two ticked and a Copy 2 courses button" width="480"></p>

**3. Let it work.** Small Canvas windows open and go through the pages. Leave them and the SidSatchel tab open. You can use other windows, and **Stop** keeps what is done so far.

<p align="center"><img src="assets/copying.png" alt="A progress bar with the page and file count for each course" width="480"></p>

**4. Open your copy.** Go to Downloads, extract the `Canvas Offline` zip, and open `index.html`. It is always one zip, however big. A USB stick formatted as FAT32 can't hold a file over 4 GB, so use exFAT or NTFS for big copies.

<p align="center"><img src="assets/done.png" alt="The finished screen with a Show in Downloads button and a list of things to know" width="480"></p>

To update or finish a copy, run it again with the same courses ticked. It skips files and most pages that have not changed, then saves a full new zip.

The screenshots use made-up courses.

## Files in your copy

Click a file link and it opens in a pop-up, like on Canvas. **Download** saves the original file to your Downloads folder.

PDFs, pictures, sound, video, text, Word, Excel and PowerPoint files show in the pop-up. This works offline, and nothing is sent anywhere.

Browsers don't let offline pages read or save the files next to them. To get around that, each of these files up to 25 MB is stored twice, which makes the copy somewhat bigger. Larger ones open in a tab, where Ctrl+S saves them.

## Search

Press **Ctrl+K** (**Cmd+K** on a Mac) on any saved page to search all your saved courses at once: pages, assignments, files, discussions, quizzes and announcements. It looks at titles and page text, not inside PDFs or other files.

## What it can't save

- **Quizzes you have not finished.** It never starts one. Finished attempts are saved with whatever results your teacher lets you see. If results can be opened only once, the page is left for you.
- **Outside tools, Inbox and account settings.** This includes quizzes made with Canvas's newer "New Quizzes" tool.
- **Notes a teacher drew on your file.** Grades, rubrics and written comments are saved, and so is your file, but not marks made on top of it.
- **Exact previews of Word, Excel and PowerPoint files.** The pop-up shows their text, tables, pictures and slides, but layout can differ a little, and charts don't show. The downloaded file is always the original. Older `.doc`, `.xls` and `.ppt` files only download.
- **Videos hosted elsewhere**, such as YouTube. You get a link.
- **Anything locked or hidden from your account.** It does not get around locks.
- **Module pages Canvas would tick off as "viewed".** These are saved in a simpler style so nothing is ticked off for you. An option opens them anyway.

The end screen lists what was missed and why.

## Privacy and safety

- **Only reads.** While copying, it blocks anything the Canvas pages try to send back, so it does not submit, post or change your work. Canvas may still note that you opened a page, for example by clearing an "unread" dot.
- **Nothing is sent to us or anyone else.** Your copy stays on your computer. It never sees your password.
- **Wide permission, briefly.** Canvas keeps files on several addresses, so it asks to read websites. It gives that permission back when the copy ends.
- **Keep your copy private.** It holds your grades, your classmates' names and your teachers' material. Use it for your own study, don't upload or share it, and follow your school's rules.

## Problems

| What you see | What to do |
|---|---|
| "You are not signed in there" | Open Canvas in the same browser, sign in, and try again. |
| The copy stopped | Run it again with the same courses. It carries on. |
| The browser is using a lot of space | It keeps a working copy so updates are quick. Remove it with **Options > Delete the browser's working copy**. |
| Something else | [Open an issue](https://github.com/SidEra-Labs-HQ/sidsatchel/issues). Leave out names, grades and course material. |

## How well tested is it?

The tests run the whole extension in a real browser against a made-up Canvas: copying, stopping, resuming, being signed out, broken downloads and rate limits. It has also been used on a real school's Canvas, where 261 saved pages opened offline with no broken pictures or dead links. Schools set Canvas up differently, so yours may show something new. The folder option and very large courses have had little testing.

## For developers

Nothing to install except [Node.js](https://nodejs.org) 24 and Chrome, Edge or Brave on Windows.

```
npm test
```

Set `BROWSER` to `chrome`, `edge` or `brave` to choose one. Tests use a temporary profile.

| Folder | What it does |
|---|---|
| `extension/lib` | Reads Canvas, plans the pages, saves files, writes the zip |
| `extension/page` | Runs inside the Canvas pages: blocks changes and takes the snapshot |
| `extension/viewer` | Goes into the copy so it works offline |
| `test` | Tests and the made-up Canvas |

## Credits and license

[MIT](LICENSE). Icons are from `@instructure/ui-icons` (MIT) and the font is Lato (OFL); see [THIRD-PARTY.txt](extension/viewer/THIRD-PARTY.txt).

Canvas is a trademark of Instructure, Inc. SidSatchel is an independent project and is not made or endorsed by Instructure.

A [SidEra Labs](https://sidera-labs-hq.github.io/) project.
