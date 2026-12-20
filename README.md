# VCZ.fr

The current version of my personal website, out in the open!

## The motivation
My website has to represent my ideal in terms of engineering. I love fast websites that respect standards as much as I
love experimenting with stuff online. Occasionally I want to tackle new challenges, like "open sourcing" my website,
using a static site generator and hosting it for free.

Every iteration adds new ideas and features to the mix like a cleaner design, performance, personality. This one will
allow me to integrate some features and keep experimenting while keeping some key ideas that have already been developed
and thoroughly thought about.

## About forking this repo to create a personal website
Yes, of course you can! If you like it, you are even encouraged to do so. Please do me two favors:
- Share your ideas by leaving your thoughts in an issue. I will gladly come back to you as soon as I can;
- Read the code, just in case some ugly monster is lying around.

## History, reversed

### v9 (current) - Lift and shift
Keeping Jekyll 4 running had become a chore of Ruby versions and gems, so we ported the website to
[Astro](https://astro.build/) with Claude. The rule for the port was strict: same appearance, same structure, same URLs.
Every page was compared against the live website until the only differences left were the intended ones. Building now
takes Node and npm, nothing else.

Now that this was done, we did a pass on the rest of the website, so make sure to rediscover it!

### v8 - Joining forces
Why have three websites when you can have just one. Seeing how difficult it was to export and maintain the recipe for UI
elements, it was best to group the blog and the apps under the umbrella of the main website. That way, all three
websites will be consistent in experience and design. This makes the whole package easier to maintain.

And look, there's a new logo animation on hover!

### v7 - Cloudflare Pages
Performance, native Jekyll version support and commercial usage were limiting factors for GitHub Pages. I wanted to
fully leverage Cloudflare and their [Pages](https://pages.cloudflare.com/) offering to migrate to the latest Jekyll
version and fully integrate my ecosystem with Cloudflare. This allowed me to host simple backends, an authentication
layer and will give me the chance to migrate off of Jekyll if and when I desire.

This version also turns off the lights for the people who prefer darker interfaces like me. The default is still light
mode though.

### v6 - Open
Similar in terms of design, this version uses [GitHub pages](https://pages.github.com/) and its static website
generator [Jekyll](https://jekyllrb.com/). This allows the website to be very lightweight by avoiding most of the hacks
of the previous version, generating the sitemap, the robots.txt file and with a layout fit for more resolutions. In
addition, the code is open to everyone and changes can be made much faster!

### v5 - Parallelogram
The reference. Very lightweight, no JavaScript, backed by a CDN. Represented my passion for performance. Made in one
inspired afternoon. This website does not aim to support older browsers.

Feature-wise, it only contains what is absolutely necessary to run it and uses hacks to avoid using JavaScript and defer
image loading.

Like the previous versions this website does not posess a backend, making evolutions difficult but not immensely...
until the website has been hand-optimized.

### v4 - HTML5 UP
One of the longest standing versions. Classic when it comes to personal websites. The design originated from HTML5 UP
and solved much of the issues encountered with the previous versions.

Nevertheless, all that comes at a shocking price: the sheer number of dependencies to download and apply made this
website heavy. I had to strip features down to the acceptable minimum. Moreover, the contents and the design were very
difficult to change.

### v3 - FlatUI
More a style update than an actual new version. This website was the first and last to contain a backend that allowed to
manage some of the contents that were presented on the website.

However, the website design prevented its support by devices with smaller viewports, even though Bootstrap 3 with a
custom UI was used.

The colors were very bright and all over the place. This changed over time.

### v2 - Portal
The first standalone personal website, with links to other creations. The design was very basic and consisted of graphic
elements of a game that I enjoyed playing at that time: Portal.

Nevertheless, the site was quite poor in terms of contents.

### v1 - Alphorm
My first website ever, hosted on a .tk domain and a free web host. Both are now gone.

The "About me" page of that website contained a quick presentation as the website focused on two creations:
- CodeX: a game where players would solve very unbalanced and difficult enigmas;
- Xoop: a cooperative game where everyone was progressing on the same levels with a social experience with achievements
  and a point system based on their contributions.