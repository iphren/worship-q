# Changelog

## [2.19.0](https://github.com/iphren/worship-q/compare/v2.18.0...v2.19.0) (2027-01-01)


### Features

* **desktop:** paste copied files and images ([#71](https://github.com/iphren/worship-q/issues/71)) ([c44e97b](https://github.com/iphren/worship-q/commit/c44e97b1ed0313756a788fabed1c6e556c83d17e))


### Bug Fixes

* keep a video in step on a laptop joining late and in the admin preview ([a52b900](https://github.com/iphren/worship-q/commit/a52b900dd6b27683613ee4bbdcf191480c6af0da))
* **output:** play a video in step when the page's clock is off ([0818862](https://github.com/iphren/worship-q/commit/08188629953677cdb723c201be557a2e1108dea3))
* **phone:** show a video where it is when the phone's clock is off ([cb20a84](https://github.com/iphren/worship-q/commit/cb20a8483585290f66a2d20d98244340a78763f5))
* **server:** accept GIF and WebP uploads on Windows ([#70](https://github.com/iphren/worship-q/issues/70)) ([0ec2bf6](https://github.com/iphren/worship-q/commit/0ec2bf6b130386ed0410a94a8926b045cb1d6c88))

## [2.18.0](https://github.com/iphren/worship-q/compare/v2.17.2...v2.18.0) (2026-12-11)


### Features

* add a big text mode for small screens (protocol 12) ([9f9830b](https://github.com/iphren/worship-q/commit/9f9830b1510ed42e0fdabfeb1c68829f18d30d34))
* **bible:** offer the Swahili Neno and Unlocked Literal Bible ([aa66c51](https://github.com/iphren/worship-q/commit/aa66c511ba1021feb0bcb0ab988bfd45d45bc142))
* **desktop:** read the paths of copied files from the clipboard ([#67](https://github.com/iphren/worship-q/issues/67)) ([cbca5a6](https://github.com/iphren/worship-q/commit/cbca5a6d43cef137b52fe59ded01f4f302b07b5c))


### Bug Fixes

* **desktop:** Escape closes only the top dialog, after fields inside it ([dd99ec0](https://github.com/iphren/worship-q/commit/dd99ec0e53a0098cec5913e536b9bf4c20a6aeca))
* **desktop:** open every red confirmation with Cancel focused ([9a679a2](https://github.com/iphren/worship-q/commit/9a679a25b470ca68b2f6a97f322bab2faff180c5))
* **desktop:** open Go live confirmations with Cancel focused ([7f8108c](https://github.com/iphren/worship-q/commit/7f8108c17ba11dc3b40e854770769d79f3eabb7f))
* **phone:** wrap long item titles in the live list ([7ff7471](https://github.com/iphren/worship-q/commit/7ff74717e8bd39ed3c8ab5f2353ba8fce5ac3826))
* **renderer:** draw a big text Bible verse larger, up to 16 % of the height ([7195dd6](https://github.com/iphren/worship-q/commit/7195dd6592ffe776205e9710af977d5a2432a775))

## [2.17.2](https://github.com/iphren/worship-q/compare/v2.17.1...v2.17.2) (2026-12-02)


### Bug Fixes

* **desktop:** pass the keyboard from the main window to its page on Windows ([ce64208](https://github.com/iphren/worship-q/commit/ce64208029c28c24bf5e67027db30126860fee83))

## [2.17.1](https://github.com/iphren/worship-q/compare/v2.17.0...v2.17.1) (2026-11-30)


### Bug Fixes

* **desktop:** let the Mac slideshow take keys before a click ([339d9fa](https://github.com/iphren/worship-q/commit/339d9facfbd3e3fcfe2dff825fa41f217cebc204))

## [2.17.0](https://github.com/iphren/worship-q/compare/v2.16.0...v2.17.0) (2026-11-30)


### Features

* **desktop:** change audio devices from the Present page ([0ef0345](https://github.com/iphren/worship-q/commit/0ef0345c5462a67ce4ca9579e92b6f2a2f3133fe))
* **desktop:** preview any slide larger on the Present page ([6e7fc02](https://github.com/iphren/worship-q/commit/6e7fc029f6df3432b36813c199d55e2f85cc7f15))
* **desktop:** scroll to items added at the end of a long run sheet ([1daa3de](https://github.com/iphren/worship-q/commit/1daa3de02db3f9b930e82e10540fdccde59d66e7))
* **desktop:** show where a website's sound plays in the preview ([da6b2a5](https://github.com/iphren/worship-q/commit/da6b2a563e64c7b392a75851606ad86b526e4f34))


### Bug Fixes

* **desktop:** give the page the keyboard when the Mac app opens ([206922b](https://github.com/iphren/worship-q/commit/206922be92b11c02d32fa236b0d37786ded50a8a))
* **desktop:** keep a video's sound on the chosen device when it is shown again ([910e881](https://github.com/iphren/worship-q/commit/910e8811200d60ff6b92b48153a88d9b7f9f8b13))
* keep a video's progress bar moving after a click on it ([9b3490b](https://github.com/iphren/worship-q/commit/9b3490bc11d13ae103ef563322ac3aecfe88819b))
* show a video seek on followers and phones before it is confirmed ([3eddef7](https://github.com/iphren/worship-q/commit/3eddef7b3cf58168c0a376bbbd4bb2a316708e43))

## [2.16.0](https://github.com/iphren/worship-q/compare/v2.15.0...v2.16.0) (2026-11-28)


### Upgrade notes

* **server:** church servers now trust only the proxies `WORSHIP_Q_PROXY_HOPS` names (1 by default, the reverse proxy) when working out a visitor's address, so `X-Forwarded-For` can no longer be used to get around per-address limits ([#57](https://github.com/iphren/worship-q/issues/57)) ([5164234](https://github.com/iphren/worship-q/commit/51642348d0f0a3beb11d217a25682b0458d4969a)). **With CloudFront in front of nginx, set `WORSHIP_Q_PROXY_HOPS=2`** in `apps/server/.env` before updating the server; until then, phones and AI assistants that come through the same CloudFront edge share one address for pairing and sign-in limits. See **Reverse proxy and CloudFront** in docs/server-deployment.md.


### Features

* **server:** let AI assistants update run sheets over MCP ([#56](https://github.com/iphren/worship-q/issues/56)) ([a9d662c](https://github.com/iphren/worship-q/commit/a9d662c2b0d5875901332b72eea388bcdac6fd4d))


### Bug Fixes

* play a shared YouTube Mix as its first video ([769c3b2](https://github.com/iphren/worship-q/commit/769c3b28f3dd195a969c00eb1586031e1c531f72))
* **router:** keep the invitation page from scrolling in iOS Safari ([146c1a4](https://github.com/iphren/worship-q/commit/146c1a4a2ff27e0bbdf1846c5ca892f2a34c9c92))

## [2.15.0](https://github.com/iphren/worship-q/compare/v2.14.0...v2.15.0) (2026-11-23)


### Features

* **desktop:** confirm before removing a background ([d734e0e](https://github.com/iphren/worship-q/commit/d734e0e5ef37cb874775d2250add5464c53df0f2))
* **desktop:** only tell the operator about removed run sheet items ([b0f6578](https://github.com/iphren/worship-q/commit/b0f65783fed13086386513fc764453572e287356))
* **desktop:** recognise the same audio input on another USB port ([ed1c446](https://github.com/iphren/worship-q/commit/ed1c4468d9f65f60fffd125b8901d1d1e580ce69))
* limit background files to 10 MB for images and 100 MB for videos ([2c474dc](https://github.com/iphren/worship-q/commit/2c474dc4896954bd09efabf12faa2388d59a7024))
* **server:** report when the live audio relay stops answering ([06c4eca](https://github.com/iphren/worship-q/commit/06c4eca3117aafa5ca09122cf0c6dbca320d6663))


### Bug Fixes

* **desktop:** let the slideshow window start video sound on Windows ([8c6a510](https://github.com/iphren/worship-q/commit/8c6a510e7ba9ea0caa7802c240dc6fd13c215df7))
* **sync:** fetch deck slides whose download stopped part way ([db572ae](https://github.com/iphren/worship-q/commit/db572ae681c7142e2771d7fa35e0a5bce1bed8e1))

## [2.14.0](https://github.com/iphren/worship-q/compare/v2.13.0...v2.14.0) (2026-11-22)


### Features

* control a presented YouTube video from the desktop and phones ([#50](https://github.com/iphren/worship-q/issues/50)) ([0fc889c](https://github.com/iphren/worship-q/commit/0fc889c03bd0f6f676f95c9d024ff4972a5bb9b9))
* **desktop:** edit a website's address from the run sheet's Edit window ([002f632](https://github.com/iphren/worship-q/commit/002f632fce1cf0e4095acd312a2dc5e61e256f9e))
* **desktop:** say how long ago the still-live run sheet is from ([86729c4](https://github.com/iphren/worship-q/commit/86729c447703d6fa70ef5928a4b4ed032644dab0))
* turn a YouTube video's captions on and off from the desktop and phones (protocol 11) ([#51](https://github.com/iphren/worship-q/issues/51)) ([4287d49](https://github.com/iphren/worship-q/commit/4287d496c310aef6bacb3d346386a2dbea7ba582))


### Bug Fixes

* **desktop:** play YouTube music videos that refused to play on the slideshow ([644624e](https://github.com/iphren/worship-q/commit/644624eb600f99ea8291210769a14a15351575ee))
* **desktop:** send OBS sources saved at 127.0.0.1 to localhost ([99a832f](https://github.com/iphren/worship-q/commit/99a832fce5067b9e20e02f45b7ebca2a2f334b1d))

## [2.13.0](https://github.com/iphren/worship-q/compare/v2.12.0...v2.13.0) (2026-11-21)


### Features

* **desktop:** add a background image or video from a song or the Bible ([9d0ff87](https://github.com/iphren/worship-q/commit/9d0ff871906764cb0f95f4c48a74674a99d0465a))
* **desktop:** bring back the still-live run sheet banner ([21d41c9](https://github.com/iphren/worship-q/commit/21d41c9ebe905c691757c3bd28835c4f587ff675))
* **desktop:** give new workspaces their own folder and allow removing the first ([0ef5ea2](https://github.com/iphren/worship-q/commit/0ef5ea295fbb1763cb159e905bd01a282881d8b2))


### Bug Fixes

* **i18n:** label public-server workspaces "Public server" ([353baac](https://github.com/iphren/worship-q/commit/353baac4e7dbd1661519e4cd6c0de7e72905b41a))

## [2.12.0](https://github.com/iphren/worship-q/compare/v2.11.0...v2.12.0) (2026-11-21)


### Features

* **desktop:** link the privacy notice from the public server notes ([3b2c8fa](https://github.com/iphren/worship-q/commit/3b2c8fa7d29d72462fc9c88d9106c1092f85775f))
* **desktop:** workspaces without a church named after the computer ([cac07aa](https://github.com/iphren/worship-q/commit/cac07aaae1d2db1409fc096d73b83fc6120d2ddc))
* the Worship Q public server ([5cdb54a](https://github.com/iphren/worship-q/commit/5cdb54a1e5673ded8dc9f51ecc634e53fab8c8c4))

## [2.11.0](https://github.com/iphren/worship-q/compare/v2.10.1...v2.11.0) (2026-11-21)


### Features

* **desktop:** live run sheet says how far its day is, with quick switch chips ([e4f529a](https://github.com/iphren/worship-q/commit/e4f529aad36ec1f16b9278e5bf7adf55b132281a))


### Bug Fixes

* **desktop:** ask in a dialog before switching the live day, with tests ([4bf9014](https://github.com/iphren/worship-q/commit/4bf901468dc2af4351b78295e207f1c3a9f9394a))

## [2.10.1](https://github.com/iphren/worship-q/compare/v2.10.0...v2.10.1) (2026-11-18)


### Bug Fixes

* current button names in the guides; translate Click for sound ([7c9021c](https://github.com/iphren/worship-q/commit/7c9021c6ed41cf64036b46558698184d21ee06ed))
* **desktop:** Help menu opens the volunteer guide in the interface language ([cae843c](https://github.com/iphren/worship-q/commit/cae843c94e41f3a7288bba78d8338e4cef743220))
* **desktop:** macOS menu bar and system windows in the interface language ([a8208a8](https://github.com/iphren/worship-q/commit/a8208a889a203e5dab4ce0dafb19deaeb61b869f))

## [2.10.0](https://github.com/iphren/worship-q/compare/v2.9.0...v2.10.0) (2026-11-18)


### Features

* a gently moving Default background for songs ([0154d0b](https://github.com/iphren/worship-q/commit/0154d0be57434fe79fb18c0834532e852cdd151a))
* a shared translation package and a Language setting on the desktop ([073de2f](https://github.com/iphren/worship-q/commit/073de2f3c3e7fa8f78f04c474f4bcc2ef5d8a321))
* Cloudflare Web Analytics, and website screenshots rendered on Linux ([56149ac](https://github.com/iphren/worship-q/commit/56149acc8df55224c8b4b962e918042d6014e0e4))
* guides, feature pages, comparison and release notes on worship-q.com ([7ebdbfb](https://github.com/iphren/worship-q/commit/7ebdbfb354a7baef4731e10a907a95ab20654e84))
* Language comes right after About in Settings ([7b35027](https://github.com/iphren/worship-q/commit/7b3502776310b3ff57f008ab0c3bd6b2a4e29e7e))
* screenshots in another interface language ([bad13bc](https://github.com/iphren/worship-q/commit/bad13bcabf522c3121be02fcfbd8cb53f918edce))
* screenshots in Chinese, with Chinese Union Version songs and Psalm 23 ([b550909](https://github.com/iphren/worship-q/commit/b5509097ff71e064193bf27b0346061a7fe05ee0))
* search engine and AI discovery basics for worship-q.com ([96e3d76](https://github.com/iphren/worship-q/commit/96e3d7666bb0b3b643af5179fa9e66e96519fd9c))
* sermon deck and video in the website screenshots, dated the next Sunday ([e0cc300](https://github.com/iphren/worship-q/commit/e0cc300dc4860079c1978d35e15390abc3b38075))
* the admin app and output pages read their words from the catalogue ([b52aa18](https://github.com/iphren/worship-q/commit/b52aa1896e050164b4955c78f504ad89e515fca5))
* the apps in Simplified and Traditional Chinese ([b00b346](https://github.com/iphren/worship-q/commit/b00b346691d841090316a1a77818320714567b1e))
* the phone remote reads its words from the shared catalogue ([726f144](https://github.com/iphren/worship-q/commit/726f144aeb380d524b95e3a3b5ce40ed3cafd52d))
* the Present tab's run sheet keeps the current item in view ([ab62bcd](https://github.com/iphren/worship-q/commit/ab62bcd6ced248c83814116fc09253ce84685fb4))
* website screenshots rendered from the app's code ([b86e775](https://github.com/iphren/worship-q/commit/b86e775cbd5311afd62992898fbf80cdf467cbe0))
* worship-q.com in Simplified and Traditional Chinese ([75deaf2](https://github.com/iphren/worship-q/commit/75deaf26fd8aef0a7a15398d049f47590d29ddb7))


### Bug Fixes

* Chinese glossary consistency, formatting and tests ([5ae5eab](https://github.com/iphren/worship-q/commit/5ae5eab90a662b98bd491a355d35d58ee45ae26c))
* Chinese wording from the glossary review ([4165e6e](https://github.com/iphren/worship-q/commit/4165e6e507ad4d9dff9fc2158f250313f375de84))
* Go live reads 打开 in Chinese ([177a0d0](https://github.com/iphren/worship-q/commit/177a0d02fd02f51e83a77af3aa571046f9ba3bc7))
* the church server connection reads 通过教会服务器连接 ([38b5866](https://github.com/iphren/worship-q/commit/38b5866bf7f31792920e3aa4c55613501f19815c))

## [2.9.0](https://github.com/iphren/worship-q/compare/v2.8.0...v2.9.0) (2026-11-17)


### Features

* drop the slideshow preview beside the OBS monitor on the present page ([177ed0b](https://github.com/iphren/worship-q/commit/177ed0bbb858114950eeb83253c2e2c14455f80f))
* scene thumbnails beside the OBS monitor on the OBS computer, shown once two columns fit ([765fa97](https://github.com/iphren/worship-q/commit/765fa973923eef6f466320d4a9fe74bd2f79134a))
* slideshow preview under the run sheet in view-only mode too ([624ba87](https://github.com/iphren/worship-q/commit/624ba8711ccc3132c08a16643fa3904537acd97d))
* slideshow preview under the search on the present page while nothing is typed ([94ea82e](https://github.com/iphren/worship-q/commit/94ea82e85f8dbc93e6a54d7a94bd4957a1fbe121))


### Bug Fixes

* mention Bible passages in the empty live run sheet message ([e94b82d](https://github.com/iphren/worship-q/commit/e94b82d93dc68cf5cd1a6c918e46b5218c93e421))
* no focus ring on a clicked slide on Windows ([26eca9b](https://github.com/iphren/worship-q/commit/26eca9be9d17999a3034ce0d3e564304a4444fb5))
* space does nothing when nothing is on screen ([55cfeed](https://github.com/iphren/worship-q/commit/55cfeedd1b51b658a0ed28603ed7aeee24df0278))

## [2.8.0](https://github.com/iphren/worship-q/compare/v2.7.0...v2.8.0) (2026-11-17)


### Features

* a pin button on the run sheet adds pinned items in one click ([154379f](https://github.com/iphren/worship-q/commit/154379fd57294e6dc0a81849868dca0939652131))
* a setting swaps the arrow keys, so left and right step through slides ([790d15d](https://github.com/iphren/worship-q/commit/790d15d7ab5c93d12a1e6c88a3c5f55c5fe2c2dd))
* admin presentation log comes before the recordings, in a box twice as tall ([670b3bd](https://github.com/iphren/worship-q/commit/670b3bd1fc3943cce1e0d93e0d43a9964c0a9484))
* admin run sheet sits under the calendar, with the day's recordings and log beside them ([7ebc95b](https://github.com/iphren/worship-q/commit/7ebc95b9cdcad8a05565659c065331e1190aec24))
* admin run sheets and records share one date, and the presentation log scrolls in its own box ([35f5998](https://github.com/iphren/worship-q/commit/35f599884819c8fcdad1383322d40da1ebf472f9))
* columns from two wide, and the focused column comes to the middle ([97848de](https://github.com/iphren/worship-q/commit/97848ded47cba9c15385ff4e4217cbc958614734))
* from three columns wide, the focused column sits second from the left ([69b9904](https://github.com/iphren/worship-q/commit/69b9904bf9c20c8bcbd1766c70b9b6821f0d06f9))
* horizontal present layout ([6d7f836](https://github.com/iphren/worship-q/commit/6d7f8360b07bff26e8774ecfbce003d9969697de))
* present page drops the slideshow and OBS tabs, the slideshow preview sits beside the OBS monitor ([863b608](https://github.com/iphren/worship-q/commit/863b608864ad7abde99071bfa5b6dc049c27c181))
* present page slideshow preview matches the OBS monitor's height, titled with the item presented ([5aa4bff](https://github.com/iphren/worship-q/commit/5aa4bffde8a4ed1bd055de8e9f4e94be6b0b6c32))
* sidebar puts Present first, then the calendar, the library and settings ([95bb4ad](https://github.com/iphren/worship-q/commit/95bb4adff91237aa18eb6c71de708241de17da5b))
* the present page lays run sheet items side by side as columns ([cbc141e](https://github.com/iphren/worship-q/commit/cbc141e59665cae30faa70cc0188b2f7986348e4))
* the Present tab's broadcast banner shows the input level ([d61f754](https://github.com/iphren/worship-q/commit/d61f754cc4da9df5b31bae197b11c5bb764bf03b))
* the Present tab's broadcast banner shows the input level ([eb1e1c4](https://github.com/iphren/worship-q/commit/eb1e1c4e7d2bb06034008c2871c0b198b791596f))
* the run sheet item menu has an Autoplay checkbox and Reconvert ([9a8758e](https://github.com/iphren/worship-q/commit/9a8758e931793c26c4e84c3e336bc0cf5fe398f3))
* the run sheet's quick Edit window has the media file buttons ([46522e8](https://github.com/iphren/worship-q/commit/46522e85c900d707005d7f491abca75a8bf95905))
* the run sheet's song search and add buttons are one box ([46a506a](https://github.com/iphren/worship-q/commit/46a506a46a66eb60f83413ddca9d0937bfad73dc))
* the viewer's simple view shows the update restart banner ([e02a406](https://github.com/iphren/worship-q/commit/e02a40655052ab864f691405923be13a117e8ced))


### Bug Fixes

* presenting no longer lags with the window minimized or on another desktop on macOS ([64fe4f3](https://github.com/iphren/worship-q/commit/64fe4f330a729a8359abea7141bb7498c9771b9f))
* slideshow video no longer stutters on starting or when Settings opens ([f12d7eb](https://github.com/iphren/worship-q/commit/f12d7ebf7de376c342605be19461d36dbd398f88))
* the slideshow keeps its pace out of view on macOS too ([ce5a4f1](https://github.com/iphren/worship-q/commit/ce5a4f150fb005ae36da33d2d4f93521ae72f60d))

## [2.7.0](https://github.com/iphren/worship-q/compare/v2.6.0...v2.7.0) (2026-11-15)


### Features

* a New song button on the run sheet writes a song and adds it there ([79a38e7](https://github.com/iphren/worship-q/commit/79a38e7171b5f4dc976f8b836a5b80361700eece))
* a phone adds a website by typing its address (protocol 8) ([6d6b3ac](https://github.com/iphren/worship-q/commit/6d6b3acd4e6334a755fdc64e6efda452b3dfaf4a))
* a phone adds a website by typing its address (protocol 8) ([3343dad](https://github.com/iphren/worship-q/commit/3343dade6591a5ce370b41d1a6b1308b58e136eb))
* media added below the visible run sheet is scrolled into view ([05a8604](https://github.com/iphren/worship-q/commit/05a86049c1f2e886e7c9fc567af713bb81a6b17a))
* the add-website button beside the search wears the website colour ([d574683](https://github.com/iphren/worship-q/commit/d5746836d6188600e5870510fd4f2b23f5f723bb))
* the Bible and Add media buttons sit above the song search as one slim row ([28c1c8a](https://github.com/iphren/worship-q/commit/28c1c8a0996658fb9f80a97e69444d409f8563f9))
* the same file uploaded again is stored once ([ffb68a5](https://github.com/iphren/worship-q/commit/ffb68a5e94ff0cd12200d8a5a71cab1ad1791f07))
* the same file uploaded again is stored once ([172bf7d](https://github.com/iphren/worship-q/commit/172bf7dcc37f2ca5bbd70f45883c4750bc1f5e5c))


### Bug Fixes

* no Chinese text in the English strings ([3ef14e9](https://github.com/iphren/worship-q/commit/3ef14e91d598f49a01d7eb01bc1564093e23ca36))

## [2.6.0](https://github.com/iphren/worship-q/compare/v2.5.0...v2.6.0) (2026-11-14)


### Features

* a viewer can hide everything but the slideshow and subtitle previews ([67f121e](https://github.com/iphren/worship-q/commit/67f121ea241a67694a825bd7d243b21623f32599))


### Bug Fixes

* the Simple view button stands out, and Show everything stays quiet ([1659aaa](https://github.com/iphren/worship-q/commit/1659aaab70d6914a7ebea3aaaf9b253f2b72b751))

## [2.5.0](https://github.com/iphren/worship-q/compare/v2.4.1...v2.5.0) (2026-11-14)


### Features

* service records: live audio recordings, presentation log and local API ([01eeec8](https://github.com/iphren/worship-q/commit/01eeec834f821ad731141228e8e60f6eff38be85))


### Bug Fixes

* desktop opens again: the live audio share no longer reads the cloud status before it exists ([034abf3](https://github.com/iphren/worship-q/commit/034abf370b8055026c553119154168469e5d79e7))
* items dropped on the live run sheet from a follower now land ([fa69274](https://github.com/iphren/worship-q/commit/fa692743e5e165276de88cda8ba858317cc38d1e))
* reword run sheet search placeholder to list what can be added ([54fe5f0](https://github.com/iphren/worship-q/commit/54fe5f001371adeb288730f275405d32b561cdb8))
* viewer slide list follows the presented slide once the run sheet loads ([a34a0f6](https://github.com/iphren/worship-q/commit/a34a0f6c94b69ae21e445e0d05bc146ee27acd7e))

## [2.4.1](https://github.com/iphren/worship-q/compare/v2.4.0...v2.4.1) (2026-11-14)


### Bug Fixes

* viewer mode shows the same Present layout, read-only, under a View only label ([885b078](https://github.com/iphren/worship-q/commit/885b078ffa3247f99200ef1b370af9792809b9dc))

## [2.4.0](https://github.com/iphren/worship-q/compare/v2.3.0...v2.4.0) (2026-11-14)


### Features

* a web address typed into the run sheet search adds it as a website, named after its page ([36efeb4](https://github.com/iphren/worship-q/commit/36efeb439451ee675d0f1739c3bc175739f983a1))
* a YouTube link in a web item shows the video alone, filling the slideshow ([18414db](https://github.com/iphren/worship-q/commit/18414dbd6a240299d1e60af9580a839c7ea449ad))
* OBS scene controls wait for a transition to finish, and monitors refresh when it does ([ec23fb1](https://github.com/iphren/worship-q/commit/ec23fb14fa58a29dc7a29418e7ebdf0b4e0c3c49))
* the Bible button and Enter open a reference typed into the run sheet search ([a1a80f4](https://github.com/iphren/worship-q/commit/a1a80f489f2da65f10717f764c3c572851061c02))
* the switch button's arrow lists every OBS scene to switch to ([4b330db](https://github.com/iphren/worship-q/commit/4b330db02315934156696d36d4c8974c6eeedde8))


### Bug Fixes

* macOS does not nap the app while a slideshow is open ([29972db](https://github.com/iphren/worship-q/commit/29972db021800cfeaa6cbc9e0bc47754a9e35aa7))
* presenting stays responsive on macOS while the slideshow covers the main window ([68e9548](https://github.com/iphren/worship-q/commit/68e954827acf2d64bf1de887c4b62fd057e91417))

## [2.3.0](https://github.com/iphren/worship-q/compare/v2.2.0...v2.3.0) (2026-11-13)


### Features

* **desktop:** a banner warns when the app is open twice on one computer ([c2e4c3f](https://github.com/iphren/worship-q/commit/c2e4c3f9ed4096aca89f81c8616b63c9336e90b6))
* **desktop:** the newer-data screen links to worship-q.com ([6753c7b](https://github.com/iphren/worship-q/commit/6753c7b92907fe511bed66cd8a731ee3818500fc))
* Listen and Stop as headphones and stop icons on desktop, phone and admin ([cf10446](https://github.com/iphren/worship-q/commit/cf10446bcc5491f1f1b936f1179af22afed2e54f))
* live audio broadcast to desktops, phones and administrators (protocol 7) ([8fe8644](https://github.com/iphren/worship-q/commit/8fe86444f6eeb696ee05b9d7018d911e551d58fd))
* live audio line on one line that rolls to show long text, on desktop and phone ([67b6e32](https://github.com/iphren/worship-q/commit/67b6e32e0f965cc48831d11b838ab9126d67e04c))
* small start and stop buttons beside each output at the live monitor ([68eaf87](https://github.com/iphren/worship-q/commit/68eaf87921fb3890b11739681e38dda1cbae149d))
* the input level bar shows the average level on a curve, so a quiet room reads low ([3a90f6f](https://github.com/iphren/worship-q/commit/3a90f6f7374b1d3a53c288745531bbe216136469))
* view-only Run sheets section on each workspace's admin page, above devices ([6f99c3a](https://github.com/iphren/worship-q/commit/6f99c3a85ed0a84d1a6bf6da693889cae3d4a401))


### Bug Fixes

* live audio review findings, with tests for each and for the Listen front-ends ([4c194f9](https://github.com/iphren/worship-q/commit/4c194f9b61cf24279ffdfc0e0c133f3f259559a6))
* the rolling line holds at its end for three seconds, then starts again from the beginning ([8a1363b](https://github.com/iphren/worship-q/commit/8a1363ba3d9f55e21ec445f2f6a13d2242e37b13))

## [2.2.0](https://github.com/iphren/worship-q/compare/v2.1.0...v2.2.0) (2026-11-09)


### Features

* a background for Bible passages, apart from songs' ([c7315e2](https://github.com/iphren/worship-q/commit/c7315e2f13a1d5d9f7e166e52f0ca1f43f2c7d9f))
* a passage's reference and verse numbers in cyan ([30cc79b](https://github.com/iphren/worship-q/commit/30cc79b0c0252dc4b009f88be9af1783dbabc393))
* a passage's reference and verse numbers in the operator's blue ([919ccc7](https://github.com/iphren/worship-q/commit/919ccc7d5481cc71f9e8fa8436c6afa77ea85d08))
* Bible passages at 6% of the screen's height ([1be6afc](https://github.com/iphren/worship-q/commit/1be6afc7a963eb6919f2ca6fa836c9d6cd6852f9))
* Bible passages on black until a background is chosen ([be6bb65](https://github.com/iphren/worship-q/commit/be6bb65c446b4119f9acba189659591b9e61fde6))
* **bible:** books, references, parser, contents, passages, alignment and slides ([917b3f1](https://github.com/iphren/worship-q/commit/917b3f1260229685b69f5603e6ac9d5c73d1fe25))
* **bible:** short names that tell simplified and traditional apart ([c194492](https://github.com/iphren/worship-q/commit/c1944922783446adfa10076d839581f90cf06430))
* **desktop:** ⌘S / Ctrl+S saves every editor form ([2fa6ee7](https://github.com/iphren/worship-q/commit/2fa6ee7f39cfb68fc38f9131e5756388506788b5))
* **desktop:** a scribbling pencil in place of the Edit window's title ([640cd81](https://github.com/iphren/worship-q/commit/640cd81c6045f0d8f9941189c68c82f65e1a1838))
* **desktop:** Apply in the Edit window saves and stays open ([0c4e63b](https://github.com/iphren/worship-q/commit/0c4e63b5c93b4cc99569a207f2e1168a16127cef))
* **desktop:** clear screen button on the previous content banner ([9679529](https://github.com/iphren/worship-q/commit/9679529b3b9029db2439d72df700117333de8117))
* **desktop:** confirm before unpinning a library item ([3f947dc](https://github.com/iphren/worship-q/commit/3f947dc1f8eb4b20f381e231d809b8a5a0eeb135))
* **desktop:** glance at the run sheet after adding from the library ([f00c165](https://github.com/iphren/worship-q/commit/f00c165de209a97f0818913f59108146e972496f))
* **desktop:** highlight the item the slide keys act on ([ec4f496](https://github.com/iphren/worship-q/commit/ec4f49603e3568b6c28685a98430019c79229d94))
* **desktop:** make the removed-item notice easier to notice ([861c505](https://github.com/iphren/worship-q/commit/861c505833890c0e592a25967a9ad0956ef1eb15))
* **desktop:** remove a run sheet item at once, with Undo ([d4c5361](https://github.com/iphren/worship-q/commit/d4c53614e30dd55f319c41be5e0be43acc989280))
* **desktop:** scroll a long run sheet while dragging near its edges ([7bb7ef9](https://github.com/iphren/worship-q/commit/7bb7ef900fb7288edd2469cb7a6c394fdcec511f))
* **desktop:** show the year and colour the library usage stats ([76e2440](https://github.com/iphren/worship-q/commit/76e24404b53a1bc3883fad999fe6538bba568689))
* **desktop:** Space hides lyrics, Enter moves on, arrows seek a live video ([459f43c](https://github.com/iphren/worship-q/commit/459f43c9593ddfd373f66d625f96a2bdaa79c4e2))
* **desktop:** the Bible window, passage items and the workspace's versions ([8130a89](https://github.com/iphren/worship-q/commit/8130a897333a2ff218f273c5728c5bf5d92c0462))
* icon buttons, double-click to add songs, and a visible scroll track ([17392b7](https://github.com/iphren/worship-q/commit/17392b7a6de56101a1b5e460631be14bfadf4e3d))
* item-kind icons on phones and the admin page, and a mute toggle in the admin preview ([1d1fa3b](https://github.com/iphren/worship-q/commit/1d1fa3bffd0bbca39a026ef69392defaf3bca1ea))
* list chosen versions as selected, and hide the list at two ([ee0d841](https://github.com/iphren/worship-q/commit/ee0d8411663c2bc214d28053d61ae9301600c4d5))
* number a Bible passage's slides, as 1 / 3, when it has several ([8cbaf7d](https://github.com/iphren/worship-q/commit/8cbaf7d3177213d73c0f3cdaff0888e3826825c0))
* passage songs in the records, the store and protocol 6 ([01523da](https://github.com/iphren/worship-q/commit/01523dacb261525b4494658ff2ccaee230ff722a))
* present Bible passages side by side on the slideshow and browser outputs ([1d92d69](https://github.com/iphren/worship-q/commit/1d92d693a5011d098291d75438c22929591af4f0))
* **scripts:** a laid-out summary when the server update finishes ([dde04ea](https://github.com/iphren/worship-q/commit/dde04eaf39d42bf1f0bbe2ba8f1b5902e65e9c0b))
* **server:** Bible providers, availability, contents, passages and routes ([60de4bf](https://github.com/iphren/worship-q/commit/60de4bf68ac9ce3ec7b2d6e1da4e7014eea50fe9))
* the Bible badge in the slides' cyan ([0714246](https://github.com/iphren/worship-q/commit/071424638495e32eb0062642438b1273120c3afa))
* the Bible on phones, through the desktop they are connected to ([a3ebbaa](https://github.com/iphren/worship-q/commit/a3ebbaae7633b0462bd43e709f3382b3c74de847))
* the church's default Bible versions, chosen in the admin app ([13920e5](https://github.com/iphren/worship-q/commit/13920e5399ef96077303874a70ded44bfbcce551))
* the passage's reference and the versions' credits at fixed places on its slides ([836de87](https://github.com/iphren/worship-q/commit/836de8798ee90942baff59f436fe1784dde67a13))


### Bug Fixes

* **desktop:** a short church problem on its own line in the workspace list ([50b4755](https://github.com/iphren/worship-q/commit/50b4755f1f7b8a9a51c1f3e109a37ccd5fce8d0f))
* **desktop:** keep and download the live run sheet's videos after its date ([653d11e](https://github.com/iphren/worship-q/commit/653d11e7053510238b3532c7b8e895201c78ab50))
* **desktop:** keep the Bible window's versions on their own line under the search box ([5f4721d](https://github.com/iphren/worship-q/commit/5f4721dacc387261920dc607fdfac8b1bac3d1a2))
* **desktop:** keep the locate button above the Last shown chip ([0625078](https://github.com/iphren/worship-q/commit/0625078dc661cae0ac6d4c2093f30fb0346e86ae))
* **desktop:** notice what the server offers while the app runs, and on Sync now ([4b538dd](https://github.com/iphren/worship-q/commit/4b538ddea3083efd7e3f0239c4b5cee947ae29b9))
* **desktop:** open a menu upwards when it only just does not fit below ([743035f](https://github.com/iphren/worship-q/commit/743035faa5559bd2af3ad83b73654ab14d67e73e))
* **desktop:** switch the audio output while a video is playing ([94c16f8](https://github.com/iphren/worship-q/commit/94c16f8b22640c77dbbcc0ba213d0c388e46e52c))
* **desktop:** the operator window reopens at its minimum size on a Retina display ([3c25219](https://github.com/iphren/worship-q/commit/3c252193c0bd8a2078eeca1c11e2eec231d72416))
* **desktop:** the same video keys on the slideshow window as on the operator window ([6c23cab](https://github.com/iphren/worship-q/commit/6c23cab60de62503621cf3cceff23ee088cd41dc))
* draw a passage's slides alike, without alternating shading ([7840627](https://github.com/iphren/worship-q/commit/784062764d6d67f4bac191f2372f28e04586394d))
* improve output formatting in server info display ([fa13bb0](https://github.com/iphren/worship-q/commit/fa13bb0a1e0506dd50bb169acaf766c41442a231))
* offer the Bible straight after the server starts, and notice changes on desktops ([5f8e22e](https://github.com/iphren/worship-q/commit/5f8e22e63eab7b15ec9e01dd9254faab009a6ead))
* **store:** number a song edit after every revision kept ([dea5b43](https://github.com/iphren/worship-q/commit/dea5b43e7a961c443cd8d2bb1d1c807e6ca29574))
* **store:** pull everything again once, so synced songs get their videos and passages ([05beff0](https://github.com/iphren/worship-q/commit/05beff0a9c220c69ecd18f4871f69cd9953d25f7))
* **sync:** pull everything again after a protocol upgrade, taking fields older builds dropped ([7fe7df3](https://github.com/iphren/worship-q/commit/7fe7df382f3ba9d2082830084cc9ed55e54cd026))

## [2.1.0](https://github.com/iphren/worship-q/compare/v2.0.0...v2.1.0) (2026-11-08)


### Features

* **admin:** call the slides library type Media, with image and video items ([b556ffb](https://github.com/iphren/worship-q/commit/b556ffb7120bc65ca06b9698281b16c3f29feebd))
* browser slideshow pages play video sound, asking for a click where the browser requires one ([61428af](https://github.com/iphren/worship-q/commit/61428af30753c0f6eea14bc5915b1d6c3d8101ac))
* **desktop:** choose where video sound plays, and the audio input ([285cb23](https://github.com/iphren/worship-q/commit/285cb23faa2b69257ba322e1eb3e62912821f6f1))
* **desktop:** colour item badges by kind ([a6b1a73](https://github.com/iphren/worship-q/commit/a6b1a73685d3ec4157a7f61218f3484b73f969f7))
* **desktop:** fetch videos for upcoming run sheets, and control a live video ([b0b8c0f](https://github.com/iphren/worship-q/commit/b0b8c0f2d6d42711a8dae102cb549b0e8a382ced))
* **desktop:** media in run sheets, by button and by dropping, and an item menu ([c97e988](https://github.com/iphren/worship-q/commit/c97e988fdf5610b5471c6c7f61323f189af7b5f4))
* **desktop:** media uploads with progress, and the Media tab ([0e89329](https://github.com/iphren/worship-q/commit/0e89329965a14929b06b797ea900d1926c8ae849))
* **desktop:** play video items on the localhost slideshow page ([53d6d36](https://github.com/iphren/worship-q/commit/53d6d3685ba89203d6530904bf7d7686ea1657da))
* **live-state:** video playback with remembered positions, Autoplay and blank ([54ad0f3](https://github.com/iphren/worship-q/commit/54ad0f3f393752f52ef3614ff0716172c8cd97cb))
* present video items on the slideshow, browser outputs and phones ([b5c5b0d](https://github.com/iphren/worship-q/commit/b5c5b0df50585de5cb84bc8646dab61c39557de0))
* **server:** images, videos, limits, originals and reconvert ([243376b](https://github.com/iphren/worship-q/commit/243376bcf3373f868ec416d78b8e28db1d5f55b9))
* **server:** protocol 5 keeps videos from older desktops, and counts video files ([c36d716](https://github.com/iphren/worship-q/commit/c36d71677399cc5238eff67a1035ffe695f7dc43))
* **session:** add a song after a chosen run sheet item ([c987d40](https://github.com/iphren/worship-q/commit/c987d408b96740b183ecfb6b5dd82bc7828cbea4))
* **session:** followers play videos on the coordinator's clock ([bb40e5d](https://github.com/iphren/worship-q/commit/bb40e5d00ec2f76a5bc1817c8c467d5fa7f3c32c))
* video songs and image decks in the records and local store ([bcef95d](https://github.com/iphren/worship-q/commit/bcef95d30a233f6428c3d6d22453ca40fbb1cfbb))


### Bug Fixes

* **desktop:** draw item menus over the window so a scrolling list neither hides nor scrolls them ([fe1c61d](https://github.com/iphren/worship-q/commit/fe1c61d8021431157cf92942b4786ebd5d7004ab))
* **desktop:** in development, the localhost pages always come from Vite ([963afb8](https://github.com/iphren/worship-q/commit/963afb8a02184dd402c1607f58dc65c7bdf8a31f))
* **desktop:** one Edit button on the Live page's items ([24cbd91](https://github.com/iphren/worship-q/commit/24cbd915b956c7099db7ea120a233a0e35f4a5c2))
* **desktop:** the video control bar under the Live page's slides ([65f943e](https://github.com/iphren/worship-q/commit/65f943ecd80e2b7d3051b1f5b76e7ee2824020b1))

## [2.0.0](https://github.com/iphren/worship-q/compare/v1.4.1...v2.0.0) (2026-11-07)


### Features

* **admin:** group devices by workspace on the Devices page ([5d6d53b](https://github.com/iphren/worship-q/commit/5d6d53b6f3cf40cb557a0ac8099a95664f047152))
* **admin:** OBS monitor and outputs beside the scenes on wide screens ([61a71c8](https://github.com/iphren/worship-q/commit/61a71c8f8b41e3cc372e5650edf071833adfdbeb))
* call OBS's virtual camera just Camera ([feaa215](https://github.com/iphren/worship-q/commit/feaa21524028aca5fa9b506b13a03993d9338253))
* control OBS from every desktop and phone of the workspace ([1af1a06](https://github.com/iphren/worship-q/commit/1af1a0628f7792fda96cb932fced3044dd5cff62))
* darken the OBS switch button and drop its status light's ring ([48e4459](https://github.com/iphren/worship-q/commit/48e4459488cff95a77a2cddea0484efde1f0bc29))
* **desktop:** dev builds share the release build's keychain entry ([8d5f453](https://github.com/iphren/worship-q/commit/8d5f453e812be9bdb633bcb574dee249e43ac2c2))
* **desktop:** give OBS its own tab and a monitor bar on the Present page ([965eb3d](https://github.com/iphren/worship-q/commit/965eb3d34a7a7ff5d02ea8df9cc6c91e03bf60ae))
* **desktop:** list every scene in the OBS tab, outputs at the bottom ([37ce77d](https://github.com/iphren/worship-q/commit/37ce77d1044662ef68ec34564d75e8bfdcf9f82a))
* **desktop:** mark the background tab the on-screen song is using ([c009d3c](https://github.com/iphren/worship-q/commit/c009d3c273a583510cece6da217fa664b9314d71))
* **desktop:** order the OBS panel switch, outputs, scenes, then status ([f0fef9e](https://github.com/iphren/worship-q/commit/f0fef9e84dff4b943ebcf5a22860f4d95258001b))
* **desktop:** pin library items to the top of the list ([d090bc2](https://github.com/iphren/worship-q/commit/d090bc217c60c432b00b33cd4e0162cde82f6797))
* **desktop:** propose the computer's own name when connecting to a church ([13081c2](https://github.com/iphren/worship-q/commit/13081c226f73649f7e29ca50fbbcda9c4031b39a))
* **desktop:** put Auto detect first in Settings -&gt; OBS ([f003fed](https://github.com/iphren/worship-q/commit/f003fed045404cbb462b7a5294d6a2bfb65dc293))
* **desktop:** reorder settings and group text options ([ff51970](https://github.com/iphren/worship-q/commit/ff519708545307162fa53e9af47c944f0bd99329))
* **desktop:** retry a failed sync or backup from the workspaces dialog ([c9781a3](https://github.com/iphren/worship-q/commit/c9781a3116c40d50c2f90927f0f7f2a0537fa0cc))
* **desktop:** show church connection state on the workspace button ([d6e15c8](https://github.com/iphren/worship-q/commit/d6e15c825cbfba5b19394c272a88600809f9dd61))
* log why phone and desktop connections close ([a3dd489](https://github.com/iphren/worship-q/commit/a3dd4891c262f717e29df7f1d490ea0c6b93d7d3))
* make the OBS monitor's refresh bar grey on the desktop and remote ([66078e0](https://github.com/iphren/worship-q/commit/66078e0860fa3f42e150bf9ec91917f1c447d93a))
* make the OBS switch button yellow on the desktop and remote ([51cf4bb](https://github.com/iphren/worship-q/commit/51cf4bb15ec5c3d49c66a7dcf352f483bb87c03b))
* **server:** administrators choose whether a pairing computer may merge its library ([45e1423](https://github.com/iphren/worship-q/commit/45e1423c6331fac00534d4328684099e010889d3))
* sharper, slower OBS monitor with a sweeping refresh bar ([7c1e00e](https://github.com/iphren/worship-q/commit/7c1e00e0143871d2f244b6306071e9aca9185a67))
* show a picture of OBS's program on the admin page ([138627e](https://github.com/iphren/worship-q/commit/138627e9e0593d7af2ca76dbafc3c641ede962e8))
* show the workspace's OBS state on the admin page ([fa8e98b](https://github.com/iphren/worship-q/commit/fa8e98bb53206aa4cb756b144a78548f345c37f5))


### Bug Fixes

* "Don't allow merging" brings nothing, even to a workspace without content ([f2cc464](https://github.com/iphren/worship-q/commit/f2cc464cecac67acac852508beb49b0c5ec4532f))
* **admin:** confirm an approved pairing instead of warning it expired ([04c53a0](https://github.com/iphren/worship-q/commit/04c53a027a3ec0bb2ccc9e65c8d929c91479e725))
* **desktop:** clear church versions when taking the church's copy ([b5f330a](https://github.com/iphren/worship-q/commit/b5f330ad3c9e60bdcc8a0cce3be3dd078d0a2722))
* **desktop:** highlight the open workspace's name instead of an "Open" label ([81cd388](https://github.com/iphren/worship-q/commit/81cd388b164ecd74124f029fb2feb813a5bfb440))
* **desktop:** keep forwarding OBS when the coordinator reconnects ([672475c](https://github.com/iphren/worship-q/commit/672475c7ef5d3c97fbed75bddcc8f1c689d469b0))
* **desktop:** lay out the pairing code beside its QR code ([38f35d8](https://github.com/iphren/worship-q/commit/38f35d8ac30071fd65515099099dd976072e85d3))
* **desktop:** notice a server updated while the app runs ([ef661ad](https://github.com/iphren/worship-q/commit/ef661ad3fbce002a3b142fdcc72b304a4af1720d))
* **desktop:** send the OBS state again when the coordinator lacks it ([2ceff16](https://github.com/iphren/worship-q/commit/2ceff16558e6e712878e71d10bf3b56c45e66421))
* **desktop:** use Credential Manager in Windows dev builds ([aca66b4](https://github.com/iphren/worship-q/commit/aca66b402d7d297c2f0c7b7c89f2b5ceb0b76156))
* forget the church defaults when leaving the church ([c31c074](https://github.com/iphren/worship-q/commit/c31c07409cb4f31a78f167bd4a9736f2ef7a46d0))
* keep hidden labels inside their scroll boxes ([ccc265a](https://github.com/iphren/worship-q/commit/ccc265a5f7a567be32860b41bf088cb89fa9272b))
* show the OBS connection problem on the switch button before the scene hint ([d53c436](https://github.com/iphren/worship-q/commit/d53c436297aad7e332c0c1577a2f12f649a47e82))


### Miscellaneous Chores

* release 2.0.0 ([29c8b6e](https://github.com/iphren/worship-q/commit/29c8b6e956fe3968e01eec20c6adca0ffe1cf811))

## [1.4.1](https://github.com/iphren/worship-q/compare/v1.4.0...v1.4.1) (2026-11-04)


### Bug Fixes

* **desktop:** sign and notarize the Mac app with Developer ID ([416c5ff](https://github.com/iphren/worship-q/commit/416c5ff5cd7f18d47cf0856b5091a7c08e713d8f))
* **server:** updates no longer fill the disk with Docker build cache ([ad1c442](https://github.com/iphren/worship-q/commit/ad1c4423d24f582cccb299287bc3008285dbfeda))

## [1.4.0](https://github.com/iphren/worship-q/compare/v1.3.0...v1.4.0) (2026-11-03)


### Features

* a song's background is the workspace's choice, not song data ([e64c5ff](https://github.com/iphren/worship-q/commit/e64c5ffb2f8f7878a590c743062ab3014c33fff5))
* **admin:** church library can show one workspace's differences ([0b6f7b7](https://github.com/iphren/worship-q/commit/0b6f7b7eabef7d5b3fc7dc653f8b5015283d11f4))
* **admin:** live previews keep a modest size, beside the run sheet when wide ([073fc37](https://github.com/iphren/worship-q/commit/073fc37cfa4c187617384074cc263cbf975ca393))
* **admin:** live view offers a website item as a link to open ([190b312](https://github.com/iphren/worship-q/commit/190b312f91759812e10c6d3ff800279a2aafdac3))
* **admin:** live view sections are divided, with more room between them ([f7f43c3](https://github.com/iphren/worship-q/commit/f7f43c345dbc491e846587f3e144456a6d0967c8))
* **admin:** workspace page lists its devices and draws its outputs live ([a8a5645](https://github.com/iphren/worship-q/commit/a8a56456680bbcf86f405cf7099ccf8efe8d7e09))
* **desktop:** lost-connection role icon breathes ([fa8bffa](https://github.com/iphren/worship-q/commit/fa8bffa7804e21a4a39f3ff4ac3b9b84f39fd312))
* manage the Church Library per type, and take its items back into a workspace ([37de296](https://github.com/iphren/worship-q/commit/37de2963d718b1bf49ef5c6446d9bb5853a71205))
* run sheets are named like "Sunday 1st Nov" ([a7c65ad](https://github.com/iphren/worship-q/commit/a7c65ad0ddc77244934b46cc460bd883e81af761))


### Bug Fixes

* **admin:** device names keep their width, details wrap below on small screens ([9f932e5](https://github.com/iphren/worship-q/commit/9f932e54fb7dd45469d47d688fb0f8d2a3df2a97))
* **admin:** live previews fill a single column, take a capped share beside the run sheet ([5784d76](https://github.com/iphren/worship-q/commit/5784d76f60cfeecfeeebb40e97401e25c59855e2))
* **admin:** names keep their width in workspace, library, run sheet and pairing rows ([d783c35](https://github.com/iphren/worship-q/commit/d783c3548956475163b047888ee1378e949c6d96))
* **admin:** own-version chip is a different colour from its-own ([567e392](https://github.com/iphren/worship-q/commit/567e392506edea97af59a3351ff88498d3aaba1f))
* **admin:** own-version chip is amber, as a version at odds with the church's ([6102527](https://github.com/iphren/worship-q/commit/61025270da573f8fb08fdfbb425a6d7a3b3520ef))
* **admin:** short type badges, plain workspace names in the library list ([cff9581](https://github.com/iphren/worship-q/commit/cff9581cf53f15c20280c82678356d609fb9bcb4))
* **admin:** signing out shows the sign-in page ([ff65e5c](https://github.com/iphren/worship-q/commit/ff65e5c75d8d2e071b697166b3627e142687ceb4))
* **admin:** subtitle preview keeps its text in the middle of the bar ([3285e3d](https://github.com/iphren/worship-q/commit/3285e3d40cee4526fbd034ce199651a8cd836748))
* **desktop:** no church or versions badges in the song library ([176e77f](https://github.com/iphren/worship-q/commit/176e77f6c4c221a928434742fbd5b83af0404917))
* **desktop:** reloading the window ends its LAN server and connections ([5ee6cc2](https://github.com/iphren/worship-q/commit/5ee6cc2b01040ad39dc1bac7ae130ad1c51bf81c))
* **desktop:** slide deck and website badges are icons, not words ([82aa280](https://github.com/iphren/worship-q/commit/82aa280ff556dcc2c183eeeab60bb2797f6d4663))
* **desktop:** song versions switch applies on Save ([f2b4a9b](https://github.com/iphren/worship-q/commit/f2b4a9b9f081a2d69de44c4fbee3d054ed884fe3))
* improve warning message for nearly full volume ([700e0a8](https://github.com/iphren/worship-q/commit/700e0a8983142f872ba82e5a231fac815ea3d74c))
* update role labels for consistency in language ([f7340c7](https://github.com/iphren/worship-q/commit/f7340c704d8ff86eaddde31cb78aff8a8b973a51))

## [1.3.0](https://github.com/iphren/worship-q/compare/v1.2.0...v1.3.0) (2026-11-03)


### Features

* **admin:** background videos play as soon as the preview opens ([9a35ae1](https://github.com/iphren/worship-q/commit/9a35ae10b745c49c7c103ed9ef663bb1a3fa9827))
* **admin:** bars show each storage type's share of the total ([f87e860](https://github.com/iphren/worship-q/commit/f87e8609f67ad019f4875b270177d83d30f4d0bd))
* **admin:** library tabs for slides and websites, search, and a preview drawer ([78806a8](https://github.com/iphren/worship-q/commit/78806a8824f64276621a2cad9aaebfd2b69921a4))
* live role badge with role menu ([6ef8f73](https://github.com/iphren/worship-q/commit/6ef8f737de40143b9f4a11a0b8a4a1faa9ffff1a))


### Bug Fixes

* a restarted coordinator numbers past what it sent before ([8e9eda5](https://github.com/iphren/worship-q/commit/8e9eda55130ded9bc4c2c19b08c5b1c506ac948e))
* **admin:** font setting buttons wrap instead of overflowing ([9e594b5](https://github.com/iphren/worship-q/commit/9e594b51165cdfd5a9c66e912a86a4e20b85d980))
* **admin:** leave revoked devices out of the device list ([0ac27c5](https://github.com/iphren/worship-q/commit/0ac27c5314d17e33626f761f76c72c4026941020))
* **admin:** storage table columns keep their gap on narrow screens ([c6cb012](https://github.com/iphren/worship-q/commit/c6cb0128c51f642623b43422f2afa084d9eb4541))
* followers catch up with a restarted coordinator ([0b35569](https://github.com/iphren/worship-q/commit/0b35569b07005d2591e599aee6e6bd4f3586797f))
* **server:** bundle the search package and install its dependencies ([d85b9da](https://github.com/iphren/worship-q/commit/d85b9da54c6975d4217fdf5c9b269878d82a44fb))

## [1.2.0](https://github.com/iphren/worship-q/compare/v1.1.1...v1.2.0) (2026-11-03)


### Features

* implement phase 3, church administration ([43e52dd](https://github.com/iphren/worship-q/commit/43e52dd0fe71871021d12da46aa56e2728dd1a8c))


### Bug Fixes

* implement live state presence handling for desktops after outages ([61ca0fe](https://github.com/iphren/worship-q/commit/61ca0fefbe98b38952fc17b9fc97949bcac82605))
* phase 3 review findings ([3529d32](https://github.com/iphren/worship-q/commit/3529d321c6f09356a87d68652eb0e62397bc8ea1))
* presence-message fix for stale follower data ([320b393](https://github.com/iphren/worship-q/commit/320b3933f4c02baa5c29a9d6d40a638a829756ff))
* six role-divergence bugs across the relay, transport switch, LAN transport and LiveLink ([e73ee35](https://github.com/iphren/worship-q/commit/e73ee35734e4c3681a7d146f3b492b67ce210e7c))

## [1.1.1](https://github.com/iphren/worship-q/compare/v1.1.0...v1.1.1) (2026-11-02)


### Bug Fixes

* implement claim handling in Relay to restrict coordinator role assignment based on server decisions ([665312d](https://github.com/iphren/worship-q/commit/665312d8cccf21eb91427238d974f4fe767a3fd0))

## [1.1.0](https://github.com/iphren/worship-q/compare/v1.0.1...v1.1.0) (2026-11-02)


### Features

* add title editing functionality for decks and websites ([18581cd](https://github.com/iphren/worship-q/commit/18581cdeb8c3763b21a6e058ea580424ee875e44))
* implement last shown tracking for live presentations and update related components ([5e6f8ec](https://github.com/iphren/worship-q/commit/5e6f8ec55686a723e2699665598ec28c87a84c76))


### Bug Fixes

* adjust button class for better layout in live presentation ([a18028f](https://github.com/iphren/worship-q/commit/a18028fcf39431007de6b45f02c1b00664bb3ae2))
* enhance credential handling and user feedback for keychain access ([b42d238](https://github.com/iphren/worship-q/commit/b42d238345e2f915d91ab08609590db539b8f24e))
* enhance transport handling with last ready state and add tests for transport switching ([238925e](https://github.com/iphren/worship-q/commit/238925e6e9f7f9d5a47122a73612f4506fbce512))
* implement role change handling in LiveLink to ensure correct state transitions during relay updates ([2af8bff](https://github.com/iphren/worship-q/commit/2af8bff5e1daa76233dacbb2f84494d58cd2c9a8))
* move OutputLinks section to maintain layout consistency in SettingsPage ([99d4b80](https://github.com/iphren/worship-q/commit/99d4b80f269db9940d57eef047e23ae4a1a614fa))
* update dialog titles for live editing and improve volunteer guide instructions ([4829631](https://github.com/iphren/worship-q/commit/4829631498605dc534e3f214b99c0025f1c65bc2))
* update LastShownChip and Live component styles for better visibility ([15c4d49](https://github.com/iphren/worship-q/commit/15c4d497ef59997521dc8a76363b077572704e7b))
* update OutputLinks component and related translations for clarity and consistency in SettingsPage ([0b49bef](https://github.com/iphren/worship-q/commit/0b49bef194d105ca6f1947fa17692a526569550a))

## [1.0.1](https://github.com/iphren/worship-q/compare/v1.0.0...v1.0.1) (2026-11-02)


### Bug Fixes

* ensure device ID is present to avoid nameless device list entries ([b172274](https://github.com/iphren/worship-q/commit/b172274be045778a0a24d1a2d6d16e64c39ac02c))

## [1.0.0](https://github.com/iphren/worship-q/compare/v0.5.1...v1.0.0) (2026-11-01)


### ⚠ BREAKING CHANGES

* protocol version 2. Desktops on 0.5.0 or earlier show an update banner and stop synchronizing until updated; follow the rollout order in docs/server-deployment.md.

### Features

* implement phase 2 ([99ed819](https://github.com/iphren/worship-q/commit/99ed819569e1902393bf3b5541ad755bcda896b5))


### Bug Fixes

* version mismatch message ([191bcea](https://github.com/iphren/worship-q/commit/191bceac5a8f8a7fe5010f1e64e647319c20229b))

## [0.5.1](https://github.com/iphren/worship-q/compare/v0.5.0...v0.5.1) (2026-10-31)


### Bug Fixes

* improve update process messaging and restart confirmation ([6e3c48e](https://github.com/iphren/worship-q/commit/6e3c48e65be9e0547d41e408668cbf0de3450d2a))

## [0.5.0](https://github.com/iphren/worship-q/compare/v0.4.0...v0.5.0) (2026-10-31)


### Features

* enhance Live component with live text display and update RemoteItemView structure ([9eaa82f](https://github.com/iphren/worship-q/commit/9eaa82ff1f8294a111d878b5e63ba56367adb73b))

## [0.4.0](https://github.com/iphren/worship-q/compare/v0.3.0...v0.4.0) (2026-10-29)


### Features

* **remote:** implement song search functionality and run-sheet editing from remote controllers ([80bdbd7](https://github.com/iphren/worship-q/commit/80bdbd7d72553e84cdbf93246e98c25368da37ce))
* update icon options and improve output panel button styles; remove end presentation references ([70fa4ad](https://github.com/iphren/worship-q/commit/70fa4ad73c72bdac0c9c4fbc0d3001148c688202))


### Bug Fixes

* update close action logic in OutputPanel to handle disabled state correctly ([ff67e56](https://github.com/iphren/worship-q/commit/ff67e56cd0499406674e35b4cc57dfcf377a319e))

## [0.3.0](https://github.com/iphren/worship-q/compare/v0.2.0...v0.3.0) (2026-10-27)


### Features

* add locate button and improve slide following functionality ([a899c23](https://github.com/iphren/worship-q/commit/a899c2386c61b0b825f404da9a95c4ff2604c84d))
* enhance window restoration logic and state management ([2f2477f](https://github.com/iphren/worship-q/commit/2f2477f3695ba0537b875dd87fbcbdb11df6261b))
* implement ping-pong mechanism for connection stability and timeout handling ([9b3e9f8](https://github.com/iphren/worship-q/commit/9b3e9f81983baea80ba13c8048f8abe51e126538))

## [0.2.0](https://github.com/iphren/worship-q/compare/v0.1.0...v0.2.0) (2026-10-25)


### Features

* add background selection functionality to SongForm and SettingsPage ([065c7c6](https://github.com/iphren/worship-q/commit/065c7c670f39d47508235dedc81a096cb074a1fc))
* add clear screen functionality and update related components ([f42d7f9](https://github.com/iphren/worship-q/commit/f42d7f9935daffc83fa72ac0631494c14d960e02))
* add confirmation dialog for removing songs from the run sheet ([e04c71f](https://github.com/iphren/worship-q/commit/e04c71f6bb31a47a101da6e6957d15b413ad37ae))
* add DeckBadge component to display imported slide deck status in song listings ([33d158f](https://github.com/iphren/worship-q/commit/33d158fab8dd3e2e12e98c63212e33488a9f1df7))
* add functionality to add songs to run sheet with visual feedback ([736fbef](https://github.com/iphren/worship-q/commit/736fbefdc782c3f75b8a7e958032735c5adc9521))
* add item selection and flash effect in RunSheetEditor and Live components ([35fc759](https://github.com/iphren/worship-q/commit/35fc759dcb1b79e4451731e836d0ba377c354a8e))
* add keyedItemId prop to RunSheetEditor for improved item handling ([a79c80f](https://github.com/iphren/worship-q/commit/a79c80f1c8251f191f773e2b828f54b50b204bd9))
* add local desktop app ([cf96164](https://github.com/iphren/worship-q/commit/cf961647c21a3e758afbb10b68740f43458e8e17))
* add option to hide mouse cursor during slideshow ([ab849a9](https://github.com/iphren/worship-q/commit/ab849a926f9b48401088bbf790c99b828c34620c))
* add plugin to reload on logic change for better development experience ([671509e](https://github.com/iphren/worship-q/commit/671509e46189d2f9df48e50ca74ca05c32847493))
* add slide deck import functionality with LibreOffice and Ghostscript ([a44dd5d](https://github.com/iphren/worship-q/commit/a44dd5de47d43e5365688a49db33b551304f120b))
* add SongBackgroundFields component and integrate it into SongForm and SettingsPage for improved background management ([7f17889](https://github.com/iphren/worship-q/commit/7f17889f7099819cbfebbfa7fa2be6567b5f7831))
* add SongPeek component for displaying song details on hover ([61b1ff5](https://github.com/iphren/worship-q/commit/61b1ff5e879aeb754b1ed3e22e3dad3755409387))
* add SVG icons and update HTML to include favicon and apple touch icon ([2c1a57d](https://github.com/iphren/worship-q/commit/2c1a57d1da9e8fb0d73c22a77637771f880d23b1))
* add tabbed interface for song editor and adjust sidebar width in SongsPage ([0c97dea](https://github.com/iphren/worship-q/commit/0c97dea2d948aab4cca92a57f40a1b1ce87cda17))
* add tauri-plugin-window-state for window management and enhance UI with drawer functionality ([22d5e0d](https://github.com/iphren/worship-q/commit/22d5e0d2b71ca8c7c7c28b0a39218ced8cd5e5f1))
* add thumbnail support for slide images and update related components ([f896168](https://github.com/iphren/worship-q/commit/f896168a347ba243b26bad617e6a558ec50758db))
* add transition effect for lyrics in Slide component ([2deed1c](https://github.com/iphren/worship-q/commit/2deed1c785238e83a42b4343e9b83772e2247458))
* add video playback on hover in BackgroundPicker component ([77413bb](https://github.com/iphren/worship-q/commit/77413bba431d6fe8f14a63603ab7ae04ebf20ebe))
* add website support to songs, enabling live web page display during presentations ([38d9d16](https://github.com/iphren/worship-q/commit/38d9d161c3a52cd77ab419b5c80eb3b711df5e6a))
* disable auto-correction and spell check for search inputs in RunSheetEditor and SongsPage ([c315a4f](https://github.com/iphren/worship-q/commit/c315a4fd05eb0bd2e4bf063047bec0fdeb3f9a3d))
* enhance background settings with workspace and song tab options ([857c29b](https://github.com/iphren/worship-q/commit/857c29b6caa8687ecf8dae30538542c9d1e00827))
* enhance date display and navigation in CalendarPage component ([1cd3922](https://github.com/iphren/worship-q/commit/1cd3922c476a6ae53b3d999b9f59fd8e22268ece))
* enhance monitor management and output selection for macOS ([0e0eaf4](https://github.com/iphren/worship-q/commit/0e0eaf471f560f385f921b7889e08271d8081b8e))
* enhance navigation by adding icons to pages and improving NavButton component ([df208b1](https://github.com/iphren/worship-q/commit/df208b139e83b79169461cf0a3f41e63af5afa07))
* enhance output window management and presentation controls ([0f2af8e](https://github.com/iphren/worship-q/commit/0f2af8e863dc451dd4220ea9c064bced61058bca))
* enhance scroll handling and cleanup in OutputApp component ([667ca3f](https://github.com/iphren/worship-q/commit/667ca3f7fea84e7d03799293c737cdbeb46a7c56))
* enhance search functionality with hints for songs, slides, and websites ([38670ef](https://github.com/iphren/worship-q/commit/38670efcc57991ac5525c3175dc7b31b9c0c7e0b))
* enhance shortcuts functionality and update volunteer guide for slide navigation ([c552bce](https://github.com/iphren/worship-q/commit/c552bce6d892e09ac047ef18945e08628da06dcf))
* enhance slide navigation and presentation controls with new shortcuts and functionality ([9c7f52b](https://github.com/iphren/worship-q/commit/9c7f52b157b7a9b47a09fa6be665a56ce99946ba))
* enhance slide navigation and scrolling behavior in Live component ([7e77898](https://github.com/iphren/worship-q/commit/7e77898258cf38460ae676fac6b2afcc462e3e93))
* enhance song background handling with new types and localization support ([cf4bdeb](https://github.com/iphren/worship-q/commit/cf4bdeb03d476efca5302a40934ef1ebe69a3c1b))
* enhance song management with additional fields and search capabilities ([c98bc4a](https://github.com/iphren/worship-q/commit/c98bc4a28e0344b2f77edbf0461e0f2dbe3dffc5))
* enhance workspace background directory management and streamline output monitor retrieval ([4a9d348](https://github.com/iphren/worship-q/commit/4a9d348e1ed03504584e674e83b0a08f010b0d74))
* enhance workspace title handling and localization support ([5e40b22](https://github.com/iphren/worship-q/commit/5e40b227c03a4ab066d740a2460401b4f27a4cf5))
* implement automatic update functionality with process management ([d4d7cc1](https://github.com/iphren/worship-q/commit/d4d7cc122b30f3b916371343ecd064f6cace7f13))
* implement Church Library management for workspaces ([592d96a](https://github.com/iphren/worship-q/commit/592d96ab883cd50c380c4e24c0a8b867ac442044))
* implement drag-and-drop functionality for reordering songs in the run sheet ([dc0104d](https://github.com/iphren/worship-q/commit/dc0104ddf9ea8fcc8b3f9e0dbfff0a3383a5b64a))
* implement icon component and update navigation to use icons ([030cb07](https://github.com/iphren/worship-q/commit/030cb07e3b35adc4eb2b4f554cdee30d4d59177e))
* implement scroll memory functionality across multiple components ([7d269d6](https://github.com/iphren/worship-q/commit/7d269d68c6173098e083d5da00db87539151d50a))
* implement synchronization logic for workspace content and state management ([47865d0](https://github.com/iphren/worship-q/commit/47865d0ffab9130a5a5cfac3336b630bf7e05e3f))
* implement unblankOrNext action and enhance session browsing functionality ([0814d5d](https://github.com/iphren/worship-q/commit/0814d5d06060e908b4f6503f2e90291a85c88ee8))
* implement wellFormed function to handle broken surrogate pairs and update related components ([57d975a](https://github.com/iphren/worship-q/commit/57d975a9ccf3e4d6a21a90ffbdbcf6f431b80969))
* implement window dragging for slideshow output and enhance close event handling ([8fa0fdb](https://github.com/iphren/worship-q/commit/8fa0fdb532d8e520c554cd20cb8ca87981ed8022))
* improve date display in MonthCalendar and CalendarPage components ([566631a](https://github.com/iphren/worship-q/commit/566631a3310f79128e4c7720c1b0dae277345074))
* refactor nextMeetingDate logic and update presentation end behavior ([b77edc8](https://github.com/iphren/worship-q/commit/b77edc8c4cac84e4e17f8b236f4d69fa6d480f73))
* simplify live date display in Sidebar component ([137785a](https://github.com/iphren/worship-q/commit/137785af134318e4b1d8429057933496c7ae91a3))
* simplify window title format in English localization ([aa95b43](https://github.com/iphren/worship-q/commit/aa95b439aadf36029b19860a3efbc47b84505f3d))
* single desktop version source and release-please setup ([43a03aa](https://github.com/iphren/worship-q/commit/43a03aa547373c03bb7deedd07e22f6ad655d220))
* update CI/CD workflows for release management and add release checks ([bc3fd02](https://github.com/iphren/worship-q/commit/bc3fd02a1f813eac03be15f5d569e9eeca1c8e83))
* update color scheme for editing indicators in MonthCalendar and CalendarPage components ([9328e1b](https://github.com/iphren/worship-q/commit/9328e1b9d0b0a796e2700d7c4b23207021ed41d4))
* update color scheme for live and editing indicators across components ([bf903f7](https://github.com/iphren/worship-q/commit/bf903f767620f95ffb5ede8977edade607c9cf9c))
* update icon definitions and refactor OutputPanel action handling for improved clarity ([03f9cc1](https://github.com/iphren/worship-q/commit/03f9cc12ef85e6d308f65dde7229c3ec14da1770))
* update live state behavior to start presenting immediately with next meeting date if nothing is live ([d1444c7](https://github.com/iphren/worship-q/commit/d1444c786754993fa62cfd48f388ae024ef90776))
* update navigation and search functionality for songs library ([9044004](https://github.com/iphren/worship-q/commit/9044004bcee1c3d11576ef5aeb593ea70a515201))
* update nextMeetingDateAfter function to handle presentations ending before their date ([4c780c6](https://github.com/iphren/worship-q/commit/4c780c6eedc2c73a6fc0b72b0d8f96acf5af5933))
* update run sheet localization for improved clarity and user guidance ([fbe23bb](https://github.com/iphren/worship-q/commit/fbe23bb2c90f0061276296d2408bf850bf128a59))
* update subtitle handling to clear when a slide follows a song ([fa6ce27](https://github.com/iphren/worship-q/commit/fa6ce271eab321c806b51e2c70f2771e9c77163a))


### Bug Fixes

* adjust tab class for workspace background to improve layout responsiveness ([37eca62](https://github.com/iphren/worship-q/commit/37eca624386a8698f423f8a8338b95ae66c5c352))
* improve clarity of previous content messages in English localization ([23e0b77](https://github.com/iphren/worship-q/commit/23e0b77291a66a95428ac3372ea1157defab9df0))
* improve code styling for URL display and button in SettingsPage ([d718622](https://github.com/iphren/worship-q/commit/d7186221569627f103285843c21fa66c699089c2))
* improve font missing message and optimize missing character handling in SettingsPage ([b96b590](https://github.com/iphren/worship-q/commit/b96b5902fdf2ff4fa73fed41153454730b2a814e))
* revert previous change ([58ab387](https://github.com/iphren/worship-q/commit/58ab38703b578d46f82c8fd7d3da138db453ee48))
* update action text for "kept too long" button to improve clarity ([a47eb82](https://github.com/iphren/worship-q/commit/a47eb822ad03b833865bd143afa2108520429299))
* update canOpen logic to ensure correct behavior when no live date is present ([ff7a8be](https://github.com/iphren/worship-q/commit/ff7a8be5ceaf7668c3c8f201e254f8c4bfa67501))
* update navigation button icons for better clarity ([07cdab3](https://github.com/iphren/worship-q/commit/07cdab3bc4d110d4556024330ec2d2b8af2cb4ed))
* update output_monitor to use get_window instead of get_webview_window ([f6299c1](https://github.com/iphren/worship-q/commit/f6299c1e14cc40280dce087342b5bfda34bc7d5a))
* update previous content message for clarity ([07d80c8](https://github.com/iphren/worship-q/commit/07d80c8628ccdd60ae1cafb24b2c065a61befa86))
* update run sheet edit button label and improve copy button visibility logic ([3deea15](https://github.com/iphren/worship-q/commit/3deea157d492d3cd14eb9a74bd6a5eadc690dd83))
