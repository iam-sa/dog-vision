# Dog Vision · دید سگ

A single-page web app that shows your phone camera (or a photo) the way a dog sees it:
two-colour vision from dog cone curves (429 / 555 nm), dog acuity (~20/75), the retinal
visual streak, weaker brightness discrimination, and dim-light vision. Persian and English UI.
Everything runs in the browser with WebGL; there is no server and no build step.

- `index.html`: the whole app
- `tools/derive-dog-matrix.mjs`: derivation of the dog colour matrix (`node tools/derive-dog-matrix.mjs`)
- `manifest.webmanifest`, `icons/`: app icon and install info, so the page can be added to a phone's home screen as an app (PWA)

## Publish on GitHub Pages

The live camera needs HTTPS, and GitHub Pages provides it for free.

### Option A: in the browser, no tools
1. Sign in at https://github.com and click **New repository**. Name it, for example, `dog-vision`, set it to **Public**, and click **Create repository**.
2. On the new repository page, click **uploading an existing file**. Drag in `index.html`, `README.md`, `manifest.webmanifest` and the `tools` and `icons` folders, then click **Commit changes**.
3. Open **Settings → Pages**. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose branch `main` and folder `/ (root)`, and click **Save**.
4. Wait a minute or two. The site appears at `https://<your-username>.github.io/dog-vision/`.
5. Open that address on your phone, tap **Live camera**, and allow camera access.

### Option B: from the command line
```bash
cd dogVision
git init -b main
git add index.html README.md manifest.webmanifest tools icons
git commit -m "Dog vision simulator"
gh repo create dog-vision --public --source . --push
gh api -X POST repos/{owner}/dog-vision/pages -f "source[branch]=main" -f "source[path]=/"
```
Without the `gh` CLI, create the empty repository on github.com and run
`git remote add origin https://github.com/<your-username>/dog-vision.git` and then `git push -u origin main`.
After that, turn on Pages as in step 3 above.

### Updating
Commit and push again, or upload the changed file in the browser. Pages redeploys in about a minute.

## Notes
- **Install as an app:** on Android Chrome use the menu → *Add to home screen* / *Install app*; on iPhone Safari use Share → *Add to Home Screen*.
- Opening `index.html` directly from your phone's files, or through plain `http://` on a local network, usually blocks the camera. **Photo** mode still works there.
- If your browser's language is Persian, the page starts in Persian; otherwise it starts in English. The button in the header switches language, and the choice is remembered.
