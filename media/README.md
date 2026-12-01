# media

Images used by the site's content (project screenshots, article covers, the portrait, the logo).
They are kept here so they are committed to git and deployed with the code.

- The site serves an image from the `uploads/` folder first and falls back to this folder. Both
  appear at the same address, `/uploads/<file name>`.
- **Do not edit this folder by hand.** After adding or changing images in the admin on your own
  computer, run `npm run media:sync` and commit the result. It copies in the images your content
  uses and removes the ones it no longer uses.
- Only images are served from here. New uploads made on the live site go to the server's own
  uploads folder, not here.
