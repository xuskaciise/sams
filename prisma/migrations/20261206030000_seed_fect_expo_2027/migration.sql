-- Seeds "The FECT Commerce Expo 2027" (7 Jan 2027) with its 19-day
-- content calendar from the team's sheet, so production gets the same data
-- that was set up locally. Fully idempotent and safe:
--   * the event is only inserted if NO event with this slug exists yet
--     (an event created by hand in production is never duplicated/touched);
--   * days/pieces are only inserted under THIS migration's own event id,
--     so they can never attach to some other event;
--   * created_by = the earliest active ADMIN user; if there is none yet,
--     nothing is inserted at all.
-- Team members are NOT seeded — add the real team from Admin -> Events.

INSERT INTO "events" ("id","name","slug","tagline","description","venue","starts_at","ends_at","primary_color","accent_color","logo","is_published","created_by","created_at","updated_at")
SELECT '2778d900-6607-55ac-8c04-5bc4f94694a0', 'The FECT Commerce Expo 2027', 'the-fect-commerce-expo-2027',
  'Hal-abuurka maanta, ganacsiga berri.',
  'The FECT Commerce Expo 2027 waa bandhig sanadle ah oo ay qabato Faculty of Engineering and Computer Technology (FECT) ee Somali International University (SIU). Halkan ardaydu waxay ku soo bandhigaan mashaariic iyo fikrado ay iyagu dhiseen — AI iyo ecommerce, AI UGC, cilmi-baaris AI iyo TVET.',
  NULL, '2027-01-07 06:00:00', NULL, '#0B2A5B', '#22D3EE', NULL, true,
  admin.id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT u.id FROM "users" u
  JOIN "user_roles" ur ON ur.user_id = u.id
  JOIN "roles" r ON r.id = ur.role_id
  WHERE r.name = 'ADMIN' AND u.is_active = true AND u.deleted_at IS NULL
  ORDER BY u.created_at ASC
  LIMIT 1
) admin
WHERE NOT EXISTS (SELECT 1 FROM "events" WHERE "slug" = 'the-fect-commerce-expo-2027');

INSERT INTO "event_content_items" ("id","event_id","date","title","content_type","platform","status","purpose","script","poster_text","caption","cta","hashtags","assets_needed","created_at","updated_at")
SELECT v.id, '2778d900-6607-55ac-8c04-5bc4f94694a0', v.d, v.title, v.ct, v.fmt, v.status::"EventContentStatus", v.purpose, v.script, v.poster, v.caption, v.cta, v.tags, v.assets, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('ca63597d-6924-53f0-8707-c204ad274b2d', DATE '2026-12-07', 'Ku dhawaaqista munaasabadda (Flashback video)', 'Reel', 'Instagram Reel 9:16 · 30–40 ilbiriqsi + dib ugu wadaag Story', 'AWAITING_ASSETS', 'Xusuus iyo dareen dhis, kadibna ku dhawaaq magaca iyo taariikhda munaasabadda', 'Bilow (0–8 s): sawirro/muuqaallo bandhigyadii hore, nal cyan ah.
Dhex (8–24 s): arday, kooxo, mashaariic; xus si guud in qaar ganacsi bilaabeen, qaar shaqo heleen.
Dhammaad (24–38 s): kooxaha 2027 → kaarka ku dhawaaqista (asal caddaan, astaamaha SIU iyo FECT).
Storyboard-ka buuxa: dukumentiga qorshaha.', 'Cod: Waxay ku bilaabatay fikrad. Fikrado la dhisay, xirfado la bartay, iyo arday mustaqbalkooda u tallaabay. Qaar ganacsi ayay bilaabeen, qaar kale shaqo ayay heleen. Hadda, jiil cusub ayaa diyaar u ah. AI, ecommerce, cilmi-baaris iyo xirfado cusub. 3rd FECT Innovation & Business Expo 2027. 7 Janaayo. Hal-abuurka maanta, ganacsiga berri.
Shaashad: Waxay ku bilaabatay fikrad… / Fikrado la dhisay · Xirfado la bartay / Jiil cusub ayaa diyaar ah / AI · Ecommerce · Cilmi-baaris · TVET / 3rd FECT Innovation & Business Expo 2027 · 7 Janaayo 2027 · @thefectcommerceexpo2027', 'Waxay ku bilaabatay fikrad. 💡

Fikrado la dhisay, xirfado la bartay, iyo arday mustaqbalkooda u tallaabay. Hadda, jiil cusub ayaa diyaar u ah inuu fikradihiisa soo bandhigo.

3rd FECT Innovation & Business Expo 2027
📅 7 Janaayo 2027

Hal-abuurka maanta, ganacsiga berri.', 'La soco @thefectcommerceexpo2027 oo u dir qof xusuusta bandhigyadii hore.', '#FECTExpo2027 #SIU #Innovation #HalAbuur', 'Muuqaallo/sawirro dhab ah oo bandhigyadii 1aad iyo 2aad; muuqaal kooxaha 2027; cod sheekeeye; muusig shati leh; astaamaha rasmiga ah; oggolaansho dadka muuqda'),
  ('cd593fbc-4f62-5ee2-b09a-7af85898f4f6', DATE '2026-12-09', 'Waa maxay FECT Expo?', 'Reel', 'Instagram Reel 9:16 · 15 ilbiriqsi', 'PLANNED', 'Sharax waxa munaasabaddu tahay iyo cidda qabanaysa', '0–3 s: arday laptop ku shaqaynaya (close-up).
3–10 s: gacmo, shaashado, koox wada hadlaysa.
10–15 s: kaarka dhammaadka: magaca + taariikhda.', 'Shaashad: Waa maxay FECT Expo? → Bandhig sanadle ah · FECT · SIU → Mashaariic ay ardaydu dhiseen → 7 Janaayo 2027
Cod: ma jiro (muusig + qoraal)', 'Waa maxay FECT Expo? 🤔

Waa bandhig sanadle ah oo ay qabato Faculty of Engineering and Computer Technology (FECT) ee Somali International University (SIU). Halkan ardaydu waxay ku soo bandhigaan mashaariic iyo fikrado ay iyagu dhiseen.

3rd FECT Innovation & Business Expo 2027
📅 7 Janaayo 2027', 'La soco @thefectcommerceexpo2027 si aad u aragto mashaariicda sannadkan.', '#FECTExpo2027 #SIU #Innovation #Students', 'Muuqaal 15 s oo arday mashruuc ka shaqaynaya; oggolaansho; astaamaha'),
  ('fe0ff1e0-ebfd-5b26-b7b5-d8d9e1a9148a', DATE '2026-12-11', 'AI iyo ecommerce', 'Carousel', 'Instagram Carousel 4:5 · 5 slide', 'PLANNED', 'Si fudud u sharax sida AI u fahmo waxa macaamiishu raadinayaan', 'Slide 1: Sidee AI u fahmi kartaa waxa macaamiishu raadinayaan?
Slide 2: Waxa aad raadiso iyo waxa aad eegto
Slide 3: AI wuxuu helaa qaabka (pattern)
Slide 4: Wuxuu kuu soo jeediyaa alaab ku habboon
Slide 5: Mashaariicda arag 7 Janaayo 2027 + @thefectcommerceexpo2027
Icon cyan ah, asal caddaan.', 'Qoraalka slide-yada (kore)', 'Sidee AI u fahmi kartaa waxa macaamiishu raadinayaan? 🛒

Marka aad wax raadiso ama alaab eegto, AI wuxuu bartaa waxa aad xiisaynayso, kadibna wuxuu kuu soo jeediyaa alaab kugu habboon.

Ardayda FECT waxay arrintan ka dhigayaan mashaariic ecommerce ah. Swipe garee 👉', 'Kaydi post-ka oo u dir qof ganacsi online ah leh.', '#FECTExpo2027 #SIU #AI #Ecommerce', 'Template carousel; 4 icon'),
  ('e31ff21c-3206-54ff-ac94-7e7e0b19acbc', DATE '2026-12-13', 'Mashruuca machine learning', 'Reel', 'Instagram Reel 9:16 · 20–30 ilbiriqsi', 'PLANNED', 'Tus tusaale dhab ah oo product recommendation ah', '0–5 s: shaashad dukaan online, qof alaab tusaale ah (kabo) eegaya.
5–18 s: app-ku wuxuu soo jeedinayaa alaab la xiriirta; fallaar cyan ah oo tusaysa sababta.
18–25 s: xubin kooxda oo hal jumlad ku sharxaysa + kaarka taariikhda.', 'Shaashad: Waxaad eegtay… → AI wuxuu kuu soo jeediyay… → Sidee? Machine learning → Arag mashruuca: 7 Janaayo 2027
Cod (xubin kooxda): Nidaamkayagu wuxuu ka bartaa waxa macmiilku eego, wuxuuna u soo jeediyaa alaab ku habboon.', 'Waxaad eegtay hal shay, AI-na wuxuu kuu soo jeediyay kuwo kale oo aad jeclaan karto. 🤖

Tani waa machine learning ka shaqaynaya ecommerce. Kooxda [KU DAR MAGACA MASHRUUCA] waxay mashruucooda ku soo bandhigi doonaan 3rd FECT Innovation & Business Expo 2027.

📅 7 Janaayo 2027', 'Share garee qof xiiseeya AI.', '#FECTExpo2027 #SIU #MachineLearning #AI #Ecommerce', 'Screen recording demo-ga kooxda; magaca mashruuca; oggolaansho kooxda; alaab tusaale ah oo aan sumad dhab ah lahayn'),
  ('3489912e-5dfe-5425-846c-09aa07ad3e7b', DATE '2026-12-15', 'AI UGC iyo xayeysiis', 'Carousel', 'Instagram Carousel 4:5 · 5 slide', 'PLANNED', 'Muuji tusaale xayeysiis AI lagu sameeyay iyo isticmaalka masuulka ah', 'Slide 1: Xayeysiis AI lagu sameeyay?
Slide 2: Fikradda (brief qoraal ah)
Slide 3: Tusaalaha AI + calaamad cad: Tusaale la curiyey · AI
Slide 4: Markasta sheeg in AI lagu sameeyay
Slide 5: Taariikhda + @thefectcommerceexpo2027', 'Qoraalka slide-yada (kore)', 'Hal fikrad, hal qoraal, kadibna xayeysiis AI lagu sameeyay. ✨

Ardayda FECT waxay baranayaan sida AI UGC loogu sameeyo xayeysiisyo ganacsi, iyo sida loo sheego in AI lagu sameeyay. Tusaalahan waa mid la curiyey, ma aha xayeysiis dhab ah.

Waxbadan ka arag 7 Janaayo 2027.', 'Comment-ka noogu qor: xayeysiis AI ah ma aragtay?', '#FECTExpo2027 #SIU #AIUGC #DigitalMarketing', '1–2 tusaale xayeysiis AI oo kooxdu sameysay; calaamadda Tusaale la curiyey; oggolaansho kooxda'),
  ('026e6591-a683-5e96-a919-e0b7052a23d2', DATE '2026-12-17', 'Cilmi-baarista AI', 'Poster', 'Instagram Poster 4:5 ama muuqaal gaaban 15–30 s', 'PLANNED', 'Muuji in ardaydu su''aalo cilmi-baaris oo AI ah wax ka qabtaan', 'Poster: su''aasha cilmi-baarista oo weyn, sawirka ardayga, magaca munaasabadda + taariikhda.
Muuqaal: ardayga oo hal ama laba jumladood ku sharxaya su''aasha iyo sababta ay muhiim u tahay.', 'Cod (ardayga): Su''aashayadu waa: [KU DAR SU''AASHA CILMI-BAARISTA]. Waxaan rabnaa inaan ogaanno [KU DAR UJEEDDADA].
Shaashad: Cilmi-baarista AI · FECT Expo 2027', 'Hal-abuur kasta wuxuu ka bilaabmaa su''aal. 🔍

“[KU DAR SU''AASHA CILMI-BAARISTA]”

Ardayda FECT waxay cilmi-baaris ku samaynayaan mawduucyo la xiriira AI. Natiijooyinka ka arag 3rd FECT Innovation & Business Expo 2027.

📅 7 Janaayo 2027', 'Comment: Su''aashee AI ah ayaad rabtaa in cilmi-baaris laga sameeyo?', '#FECTExpo2027 #SIU #AIResearch #Research', 'Su''aasha cilmi-baarista oo la xaqiijiyey; sawir/muuqaal ardayga + oggolaansho'),
  ('7740323a-d8cc-58b5-aae7-f1765b65e78c', DATE '2026-12-19', 'Barashada xirfadaha iyo TVET', 'Reel', 'Instagram Reel 9:16 · 20–30 ilbiriqsi', 'PLANNED', 'Muuji tababarka iyo xirfadaha wax-ku-oolka ah', '0–5 s: gacmo shaqo ku jira (qalab ama kombiyuutar).
5–20 s: jar-jar tababar: macallin tusaya, arday isku dayaya.
20–30 s: kaarka taariikhda.', 'Shaashad: Aqoon + xirfad = fursad → TVET: barasho wax-ku-ool ah → 7 Janaayo 2027
Cod (ikhtiyaari): Waxbarashadu marka ay gacantaada gaarto, xirfad ayay noqotaa.', 'Aqoon + xirfad = fursad. 🛠️

TVET waa tababar lagu barto xirfado wax-ku-ool ah oo nolosha iyo suuqa shaqada lagu adeegsado. Bandhigga 2027 wuxuu muujinayaa tababarrada iyo xirfadaha ardayda FECT.

📅 7 Janaayo 2027
📍 [KU DAR GOOBTA]', 'Tag garee qof xirfad cusub raadinaya.', '#FECTExpo2027 #SIU #TVET #Skills', 'Muuqaal tababarka TVET; liiska xirfadaha [KU DAR]; oggolaansho'),
  ('249d9191-09a3-5de9-ba17-43f66b78611a', DATE '2026-12-21', 'Mentorrada iyo kooxaha', 'Carousel', 'Instagram Carousel sawirro 4:5 ama Reel 20 s', 'PLANNED', 'Muuji taageerada mentorrada iyo diyaar-garowga kooxaha', 'Sawir 1: koox iyo mentor miis ku wada fadhiya.
Sawir 2: mentor shaashad tusaya.
Sawir 3: koox whiteboard ku qoraysa.
Sawir 4: kaar: Koox kasta waxay leedahay mentor.', 'Shaashad (Reel): Koox kasta waxay leedahay mentor → Talo · Tijaabo · Hagaajin → 7 Janaayo 2027', 'Koox kasta waxay leedahay mentor. 🤝

Kooxaha FECT waxay hadda ku jiraan tababar iyo diyaar-garow. Mentorradu waxay la socdaan horumarkooda, waxayna ka caawinayaan inay fikradahooda hagaajiyaan.

Mahad mentorrada! 💙
3rd FECT Innovation & Business Expo 2027 · 7 Janaayo', 'Comment-ka ugu qor mahadnaq macallin ama mentor ku caawiyey.', '#FECTExpo2027 #SIU #Mentorship #Teamwork', 'Sawirro kulamada mentorrada; magacyada mentorrada [KU DAR] + oggolaansho'),
  ('6ec42a52-5900-56e1-84f8-30a3aa0a4180', DATE '2026-12-23', 'Sheeko arday hore 1', 'Reel', 'Instagram Reel 9:16 · wareysi 30–45 ilbiriqsi', 'AWAITING_CONFIRMATION', 'Muuji saameynta bandhigga: arday hore oo ganacsi bilaabay', '0–5 s: hook: ardayga oo leh: Bandhiggu wuxuu ahaa bilowgii…
5–30 s: wareysi + muuqaal ganacsigiisa.
30–40 s: fariin jiilka cusub + kaarka taariikhda.', 'Su''aalaha wareysiga: 1) Muxuu ahaa mashruucaagu? 2) Sidee buu bandhiggu kuu caawiyey? 3) Talo maxaad u haysaa ardayda 2027?
Shaashad: [KU DAR MAGACA] · FECT Expo [KU DAR SANNADKA] · [KU DAR MAGACA GANACSIGA]', 'Laga bilaabo bandhig ilaa ganacsi. 🚀

La kulan [KU DAR MAGACA], oo ka qaybgalay FECT Expo [KU DAR SANNADKA], hadda-na wada [KU DAR MAGACA GANACSIGA].

Ardayda 2027: fikraddiinna maanta, ganacsiga berri.
📅 7 Janaayo 2027', 'Share garee arday fikrad ganacsi haysta.', '#FECTExpo2027 #SIU #Entrepreneurship #Alumni', '⚠️ Ha daabicin ilaa faahfaahinta la xaqiijiyo oo oggolaansho qoraal ah laga helo ardayga. Wareysi la duubay; muuqaal ganacsiga'),
  ('a30d2ce8-f1e9-5639-9220-676aea8c3174', DATE '2026-12-25', 'Mashruucyada bandhigga', 'Carousel', 'Instagram Carousel 4:5 · 6 slide', 'PLANNED', 'Isku soo ururi afarta mawduuc ee sannadkan', 'Slide 1: Maxaa sannadkan lagu soo bandhigayaa?
Slide 2: ML iyo ecommerce
Slide 3: AI UGC
Slide 4: Cilmi-baaris AI
Slide 5: TVET
Slide 6: Taariikhda + @thefectcommerceexpo2027
Slide kasta: hal icon + hal jumlad.', 'Qoraalka slide-yada (kore)', 'Maxaa sannadkan lagu soo bandhigayaa? 👀

1️⃣ Machine learning iyo AI lagu talinayo alaabta ecommerce-ka
2️⃣ AI UGC iyo tusaalooyin xayeysiis
3️⃣ Cilmi-baaris la xiriirta AI
4️⃣ TVET iyo xirfado wax-ku-ool ah

3rd FECT Innovation & Business Expo 2027 · 7 Janaayo 2027', 'Kaydi post-ka oo noo sheeg mawduuca aad ugu xiisaynayso.', '#FECTExpo2027 #SIU #AI #TVET', 'Template carousel; 4 icon'),
  ('42306555-1de1-57ec-8e5d-f8331cc6d4d9', DATE '2026-12-27', 'Sheeko arday hore 2', 'Reel', 'Instagram Reel 9:16 · wareysi 30–45 ilbiriqsi', 'AWAITING_CONFIRMATION', 'Muuji saameynta bandhigga: arday hore oo shaqo helay', '0–5 s: hook: ardayga oo leh: Mashruucaygu wuxuu i geeyay…
5–30 s: wareysi + muuqaal goobta shaqada (haddii la oggolaado).
30–40 s: talo ardayda 2027 + kaarka taariikhda.', 'Su''aalaha wareysiga: 1) Muxuu ahaa mashruucaagu? 2) Sidee buu bandhiggu kuugu caawiyey helitaanka shaqada? 3) Talo maxaad u haysaa ardayda 2027?
Shaashad: [KU DAR MAGACA] · FECT Expo [KU DAR SANNADKA] · [KU DAR DOORKA / HAY''ADDA]', 'Mashruuc ayaa albaab furay. 💼

[KU DAR MAGACA], oo ka qaybgalay FECT Expo [KU DAR SANNADKA], wuxuu hadda ka shaqeeyaa [KU DAR DOORKA / HAY''ADDA].

“[KU DAR ERAYGA ARDAYGA]”

📅 7 Janaayo 2027', 'Tag garee arday shaqo raadinaya.', '#FECTExpo2027 #SIU #Careers #Alumni', '⚠️ Ha daabicin ilaa faahfaahinta la xaqiijiyo oo oggolaansho qoraal ah laga helo ardayga (iyo hay''adda haddii la magacaabayo). Wareysi la duubay'),
  ('7e7225f1-1b1e-547a-8f4c-12bfba43b467', DATE '2026-12-29', 'Maxaa laga baran karaa?', 'Carousel', 'Instagram Carousel 4:5 · 5 slide', 'PLANNED', 'Tus faa''iidada imaanshaha bandhigga', 'Slide 1: Maxaa laga baran karaa FECT Expo?
Slide 2: Hal-abuur
Slide 3: Xalinta dhibaatooyinka
Slide 4: Xirfado
Slide 5: Ganacsi + taariikhda', 'Qoraalka slide-yada (kore)', 'Maxaa laga baran karaa FECT Expo? 💡

✔️ Hal-abuur: fikrado cusub oo ardaydu dhiseen
✔️ Xalinta dhibaatooyinka: sida teknoolojiyaddu u xalliso baahiyo dhab ah
✔️ Xirfado: AI, ecommerce iyo TVET
✔️ Ganacsi: fikrad ilaa fursad

📅 7 Janaayo 2027', 'U dir qof aad la imaan lahayd.', '#FECTExpo2027 #SIU #Innovation #Learning', 'Template carousel; sawirro mashaariic (oggolaansho)'),
  ('10246c8f-b043-5ad7-8044-dbb96bcb40c7', DATE '2026-12-31', 'Tirinta toddobaadka ugu dambeeya', 'Poster', 'Instagram Poster 4:5 + Story countdown', 'PLANNED', 'Bilow tirinta oo xusuusi taariikhda', 'Poster: Toddobaad ayaa ka hadhay! (weyn, navy), 7 Janaayo 2027 (cyan), magaca munaasabadda, astaamaha.
Story: countdown sticker oo ku beegan 7 Jan.', 'Shaashad: Toddobaad ayaa ka hadhay! · 7 Janaayo 2027', 'Toddobaad ayaa ka hadhay! ⏳

2026 waxaan ku xiraynaa diyaar-garow, 2027-na waxaan ku furaynaa hal-abuur.

3rd FECT Innovation & Business Expo 2027
📅 7 Janaayo 2027
📍 [KU DAR GOOBTA]', 'Ku dar countdown-ka Story-gaaga si aad u xusuusato.', '#FECTExpo2027 #SIU #Countdown', 'Template poster; goobta la xaqiijiyey'),
  ('a61c032e-7ebd-54bf-a3d1-a12047f684d6', DATE '2027-01-02', 'Diyaargarowga kooxaha', 'Reel', 'Instagram Reel 9:16 · 15–25 ilbiriqsi', 'PLANNED', 'Gadaal-ka-muuqaal: xiise kordhi oo tus shaqada kooxaha', 'Jar-jar degdeg ah / timelapse: code la qorayo, demo la tijaabinayo, poster la dhejinayo, koox isku sacab tumaysa.
Dhammaad: 5 maalmood ayaa ka hadhay.', 'Shaashad: Gadaasha muuqaalka 👀 → Tijaabo · Hagaajin · Diyaar → 5 maalmood ayaa ka hadhay', 'Gadaasha muuqaalka: kooxaha FECT oo tijaabinaya oo hagaajinaya bandhigyadooda. 🔧

5 maalmood ayaa ka hadhay!

3rd FECT Innovation & Business Expo 2027 · 7 Janaayo', 'La soco akawnka si aad u aragto natiijada.', '#FECTExpo2027 #SIU #BehindTheScenes', 'Muuqaallo BTS ah oo kooxaha; oggolaansho'),
  ('52509c54-06ab-546a-84bf-efc17b648e2d', DATE '2027-01-04', 'Yaa iman kara?', 'Poster', 'Instagram Poster 4:5', 'PLANNED', 'Ballaari dhagaystayaasha oo dad cusub ku dhiirrigeli inay yimaadaan', 'Poster: Yaa iman kara? (weyn) + 4 icon: Ardayda · Macallimiinta · Ganacsatada · Cid kasta oo xiisaynaysa teknoolojiyadda; hoosta taariikhda.', 'Shaashad: Yaa iman kara? · Ardayda · Macallimiinta · Ganacsatada · Cid kasta oo xiisaynaysa teknoolojiyadda', 'Yaa iman kara? Adiga! 🙌

🎓 Ardayda
📚 Macallimiinta
💼 Ganacsatada
💻 Cid kasta oo xiisaynaysa teknoolojiyadda

3rd FECT Innovation & Business Expo 2027
📅 7 Janaayo 2027
🎟️ [KU DAR LINK-GA DIIWAANGELINTA]', 'Tag garee qof ku habboon.', '#FECTExpo2027 #SIU #Technology', 'Template poster; 4 icon; habka gelitaanka'),
  ('4c81f8f4-e7c6-5dbf-87e3-7da1002b3604', DATE '2027-01-05', 'Faahfaahinta imaanshaha', 'Poster', 'Instagram Poster xogeed 4:5 + Story', 'AWAITING_CONFIRMATION', 'Sii dadka xogta wax-ku-oolka ah ee ay u baahan yihiin', 'Poster: 4 saf oo icon cyan leh: Goob · Saacad · Diiwaangelin · Xiriir. Magaca iyo taariikhda kor.', 'Shaashad: 7 Janaayo 2027 · [KU DAR GOOBTA] · [KU DAR SAACADDA] · [KU DAR LINK-GA DIIWAANGELINTA] · [KU DAR XIRIIRKA]', 'Waxa aad u baahan tahay inaad ogaato: 📌

📅 7 Janaayo 2027
📍 [KU DAR GOOBTA]
🕘 [KU DAR SAACADDA]
🎟️ [KU DAR LINK-GA DIIWAANGELINTA]
📞 [KU DAR XIRIIRKA]

Kaydi post-kan si aad u hesho marka aad u baahato.', 'Kaydi post-ka oo u dir saaxiib.', '#FECTExpo2027 #SIU', 'Goobta, saacadda, link-ga diiwaangelinta iyo xiriirka oo la xaqiijiyey (lagama maarmaan)'),
  ('4fceab3e-8ff7-5abd-aa90-15ec79d0e79c', DATE '2027-01-06', 'Berri ayaynu kulmaynaa', 'Reel', 'Instagram Reel 9:16 · 10–15 s + Story countdown', 'PLANNED', 'Xusuusin kama dambays ah', 'Muuqaal goobta ama diyaar-garowga (booth la dhisayo), kadib kaar: Berri! + xogta imaanshaha (kaliya haddii la xaqiijiyey).', 'Shaashad: Berri ayaynu kulmaynaa! → 7 Janaayo 2027 · [KU DAR SAACADDA] → [KU DAR GOOBTA]', 'Berri ayaynu kulmaynaa! 🎉

3rd FECT Innovation & Business Expo 2027
📅 Khamiis, 7 Janaayo 2027
📍 [KU DAR GOOBTA]
🕘 [KU DAR SAACADDA]

Keen saaxiibkaa, oo berri la soco Story-yadayada.', 'Kaalay berri, saaxiibkaana keen.', '#FECTExpo2027 #SIU', 'Muuqaal goobta/diyaar-garowga; xogta imaanshaha la xaqiijiyey'),
  ('4ab7fdc7-440d-522d-9552-9e628e9e20c6', DATE '2027-01-07', 'Maalinta bandhigga', 'Story', 'Instagram Stories (1–2 saacadood kasta) + muuqaal toos ah (Live)', 'PLANNED', 'La wadaag bandhigga si toos ah; dadka aan iman karin ha la socdaan', 'Stories: soo dhoweynta albaabka → furitaanka → booth kasta (mashruuc + koox) → mentorrada → waqtiyada muhiimka ah. Ku dar sticker-ka goobta.
Live: furitaanka ama wareeg booth-yada.', 'Shaashad (Story): Maanta waa maalintii! 💙 · Hadda: [KU DAR BARNAAMIJKA / WAQTIGA] · Koox: [KU DAR MAGACA MASHRUUCA]', 'Maanta waa maalintii! 💙

3rd FECT Innovation & Business Expo 2027 wuu bilaabmay. Naga soo qayb gal, haddii aadan iman karinna la soco Story-yada @thefectcommerceexpo2027.

📍 [KU DAR GOOBTA] · 🕘 [KU DAR SAACADDA]', 'Kaalay, ama la soco Story-yada maalinta oo dhan.', '#FECTExpo2027 #SIU', 'Qof Story-yada u qaabilsan; telefoon + powerbank; barnaamijka maalinta [KU DAR]; liiska dadka oggolaanshaha bixiyey'),
  ('253cc184-f804-590a-8476-ed3aa78a8ddb', DATE '2027-01-08', 'Mahadnaq iyo dib-u-eegis', 'Carousel', 'Instagram Carousel 8–10 sawir ama Reel 30 s', 'PLANNED', 'Mahad celi oo xir ololaha', 'Sawirrada ugu fiican maalinta: booth-yada, kooxaha, mentorrada iyo martida (oggolaansho).
Reel: jar-jar highlights + kaar mahadnaq.', 'Shaashad (Reel): Mahadsanidiin! → Hal-abuurka maanta, ganacsiga berri.', 'Mahadsanidiin! 🙏

Waxaan mahad u celinaynaa ardayda, mentorrada, macallimiinta iyo qof kasta oo nala qayb galay 3rd FECT Innovation & Business Expo 2027.

Hal-abuurka maanta, ganacsiga berri. 💙', 'Haddii aad sawirrada ku jirto, tag garee naftaada oo la wadaag xusuustaada.', '#FECTExpo2027 #SIU #ThankYou', 'Sawirro iyo muuqaallo maalinta; oggolaansho')
) AS v(id, d, title, ct, fmt, status, purpose, script, poster, caption, cta, tags, assets)
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0')
  AND NOT EXISTS (SELECT 1 FROM "event_content_items" e WHERE e.id = v.id);

INSERT INTO "event_deliverables" ("id","item_id","type","quantity","platforms","sort_order","created_at")
SELECT v.id, v.item_id, v.type::"EventWorkType", 1, v.platforms, 0, CURRENT_TIMESTAMP
FROM (VALUES
  ('959c0d56-1164-5685-8e52-966e09837b35', 'ca63597d-6924-53f0-8707-c204ad274b2d', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('9f31e919-0557-566f-91b4-f719672918dc', 'cd593fbc-4f62-5ee2-b09a-7af85898f4f6', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('efc73515-bf2e-5cc5-bf85-b64d399c6d79', 'fe0ff1e0-ebfd-5b26-b7b5-d8d9e1a9148a', 'CAROUSEL', ARRAY['Instagram']::TEXT[]),
  ('16613545-b9c1-5235-b852-65d44a268ada', 'e31ff21c-3206-54ff-ac94-7e7e0b19acbc', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('7ec0e2b7-958a-5d91-81e1-24577acd4ad8', '3489912e-5dfe-5425-846c-09aa07ad3e7b', 'CAROUSEL', ARRAY['Instagram']::TEXT[]),
  ('551ae277-4217-5b97-bf98-23aad285a4b6', '026e6591-a683-5e96-a919-e0b7052a23d2', 'POSTER', ARRAY['Instagram']::TEXT[]),
  ('d4ada644-2be6-5e1a-a536-44e48b816263', '7740323a-d8cc-58b5-aae7-f1765b65e78c', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('f1c98270-eb6f-5735-a320-0884a4175952', '249d9191-09a3-5de9-ba17-43f66b78611a', 'CAROUSEL', ARRAY['Instagram']::TEXT[]),
  ('b5189514-203a-57e9-972d-f6cab43d665e', '6ec42a52-5900-56e1-84f8-30a3aa0a4180', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('9b2b874f-6d00-5dc6-b8bc-a37507737e99', 'a30d2ce8-f1e9-5639-9220-676aea8c3174', 'CAROUSEL', ARRAY['Instagram']::TEXT[]),
  ('58eb3357-ef46-5d3e-8d6f-10ef81caf914', '42306555-1de1-57ec-8e5d-f8331cc6d4d9', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('13fd470b-66f4-5e8e-ac0a-b1c34eada694', '7e7225f1-1b1e-547a-8f4c-12bfba43b467', 'CAROUSEL', ARRAY['Instagram']::TEXT[]),
  ('cdcc7456-1b4e-58d4-8027-bd818e5a28db', '10246c8f-b043-5ad7-8044-dbb96bcb40c7', 'POSTER', ARRAY['Instagram']::TEXT[]),
  ('1a151f5f-9948-5972-8db5-8a8a2581b5f1', 'a61c032e-7ebd-54bf-a3d1-a12047f684d6', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('135695a2-c01a-573c-abe1-05f4450dbae0', '52509c54-06ab-546a-84bf-efc17b648e2d', 'POSTER', ARRAY['Instagram']::TEXT[]),
  ('d6037440-4848-5d25-92fe-3a0ac57130b1', '4c81f8f4-e7c6-5dbf-87e3-7da1002b3604', 'POSTER', ARRAY['Instagram']::TEXT[]),
  ('7cc2c4cf-1a7c-5e45-aecc-5aa4eb99c66a', '4fceab3e-8ff7-5abd-aa90-15ec79d0e79c', 'REEL', ARRAY['Instagram']::TEXT[]),
  ('1c4e0623-2bea-592f-8ea9-78ad8164c8c4', '4ab7fdc7-440d-522d-9552-9e628e9e20c6', 'STORY', ARRAY['Instagram']::TEXT[]),
  ('134605e2-2e87-50e2-ab1d-da29ff5de412', '253cc184-f804-590a-8476-ed3aa78a8ddb', 'CAROUSEL', ARRAY['Instagram']::TEXT[])
) AS v(id, item_id, type, platforms)
WHERE EXISTS (SELECT 1 FROM "event_content_items" i WHERE i.id = v.item_id)
  AND NOT EXISTS (SELECT 1 FROM "event_deliverables" d WHERE d.id = v.id);
