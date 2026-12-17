# Embedding an Agora activity

1. Open a published activity and choose **Share → Embed activity**.
2. Select the starting language and height. Check the mobile preview. These
   options only change the HTML you copy, not the activity's settings.
3. Choose **Copy HTML** and paste it into your site's HTML editor. If your
   publishing tool provides its own iframe block, use **Copy link** there.

The frame fills its container. Leave scrolling enabled for long statements,
surveys and allocation lists. Keep the link below it for people who prefer
the full page or cannot use browser storage on an embedded site.

```html
<iframe
  src="https://www.agoracitizen.network/conversation/ss_4Cg/embed"
  title="Community consultation"
  width="100%"
  height="720"
  loading="lazy"
  referrerpolicy="no-referrer"
  style="border: 0"
></iframe>
<a href="https://www.agoracitizen.network/conversation/ss_4Cg">Community consultation</a>
```

Test the published page, since some hosts (including some WordPress plans)
remove custom iframes even when the editor preview works. No publisher script
or domain registration is required.

Mapping shows one statement at a time. Participants can vote, contribute
and complete required surveys in the frame. Analysis and sign-in open Agora
in a new tab. Browsers may keep separate identities for different sites;
continue in the new tab after signing in. Guest contributions and unfinished
drafts do not automatically transfer between storage partitions.

## Existing links

The Svelte app accepts `/conversation/:id/embed` and the older
`/feed/conversation/:id/embed`. A redirect from `www.agoracitizen.app` to
`www.agoracitizen.network` must preserve the activity ID and embed path.
Existing frames with `scrolling="no"` should be updated to allow scrolling.
