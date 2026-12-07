/*
 * THE PORTAL'S PHOTOGRAPH, A NEW ONE OF SOUTH AFRICA EVERY DAY (S16, 31 Oct).
 *
 * How it got here. The sign-in, the dashboard band and the room behind the sign-in card all used remittance-cover.jpg, a
 * 1 672 x 609 strip the iPad's tall panel blew up four times ("there needs to be a good quality picture", the third time).
 * Llandudno at sunset replaced it -- Stephan downloaded it and sent it, so it is OURS (public/brand/portal-photo.webp,
 * "It's a safer way"). Then, of the board of South African candidates at /portal/photos: "I really like the photos ...
 * can we have like a new photo of South Africa ... every single day?"
 *
 * THE DAY DECIDES, NOT THE PERSON. photoOfTheDay counts whole days in Johannesburg since a fixed start and walks the
 * rotation, so every client sees the same photograph on the same day, a new one at midnight, and every one of them
 * before any repeats. Derived, never stored: no job to run, nothing to forget.
 *
 * WHERE EACH ONE COMES FROM. Llandudno is the app's own copy. The others load from Unsplash at the size each place
 * needs, because this session could not download them (the container's network refuses images.unsplash.com); each
 * carries Llandudno underneath, so a day Unsplash cannot be reached shows Llandudno rather than a blank panel. When the
 * network allows it, each gets `local` like Llandudno and nothing else changes. The photographer is credited on the page
 * for whichever is showing.
 *
 * THE MIX (31 Oct, after seeing the people and the cities: "move the nature to 40 ... 35 other ... twenty-five city"):
 * 10 nature, 8 people, 6 city, all South African -- 24 then; 64 since S23 (26 nature, 22 people, 16 city). The remittance advice does not rotate: an advice is a document, and two copies of one should look alike.
 */
export type PortalPhotoKind = 'Nature' | 'City' | 'People'

export interface PortalPhoto {
  /** Unsplash's id for the photograph (its page is unsplash.com/photos/<id>). */
  id: string
  /** The image path on images.unsplash.com. */
  photo: string
  kind: PortalPhotoKind
  title: string
  place: string
  by: string
  /** The photographer's Unsplash username, for the credit's link. */
  user: string
  size: string
  /** Where the band (wide and short) frames it; the sign-in (tall) is centred. */
  band?: string
  /** The app's own copy, when there is one. */
  local?: string
  /*
   * A LINE TO GO WITH IT (31 Oct; Stephan: "say something nice ... cool stuff about South Africa ... inspirational ...
   * quote from good people ... stuff of power. Things that build people, things that drive people"). A quote carries
   * `who`; a line of the firm's own about the place has none. ONLY QUOTES ON GOOD AUTHORITY: the internet credits
   * Mandela, Einstein and Churchill with a great deal they never said, and a misquote on a firm's portal is the kind of
   * small carelessness clients notice. The facts in the firm's own lines are checked (Table Mountain's sandstone is
   * hundreds of millions of years older than the Himalayas; the Drakensberg basalt is about 180 million years old;
   * Johannesburg and the Witwatersrand gold rush both date from 1886; the Cape Floral Kingdom is the smallest of six).
   */
  line: string
  who?: string
}

export const PORTAL_PHOTOS: PortalPhoto[] = [
  /* NATURE -- about 40% (Stephan, 31 Oct: "move the nature to 40 ... 35 [people] ... 25 city"). */
  { id: 'W0tOuiKeyXU', photo: 'photo-1570003448157-b20009be4ba4', kind: 'Nature', title: 'An old bull elephant', place: 'South Africa', by: 'Ante Hamersmit', user: 'ante_kante', size: '4608 × 2592', line: 'I learned that courage was not the absence of fear, but the triumph over it.', who: 'Nelson Mandela' },
  { id: 'eU6Da03AsUQ', photo: 'photo-1583654646893-b89ba9d3849c', kind: 'Nature', title: 'Llandudno at sunset', place: 'Cape Town', by: 'Byron Breytenbach', user: 'ohdiehard', size: '5842 × 3895', band: 'center 46%', local: '/brand/portal-photo.webp', line: 'Where two oceans meet the mountains, the day ends in gold. Finish yours the same way.' },
  { id: 'bUOMCTiUymE', photo: 'photo-1507274274451-b203cf128a8f', kind: 'Nature', title: 'The Three Rondavels at dusk', place: 'Blyde River Canyon, Mpumalanga', by: 'Matthias Mullie', user: 'matthiasmullie', size: '6932 × 2772', line: 'After climbing a great hill, one only finds that there are many more hills to climb.', who: 'Nelson Mandela' },
  { id: 'YMJUpl8YWnE', photo: 'photo-1658095513380-258816ec8e85', kind: 'Nature', title: 'A zebra and her foal', place: 'Kruger National Park', by: 'Simona Marinkova', user: 'zhenomad', size: '6000 × 4000', line: 'Strength is passed on. What you build today, someone carries tomorrow.' },
  { id: 'bWE2CLXU0bM', photo: 'photo-1645777762248-cd62e0c9149a', kind: 'Nature', title: 'The canyon and its river', place: 'Blyde River Canyon, Mpumalanga', by: 'Asher Pardey', user: 'asherpardey', size: '6401 × 4267', line: 'The impediment to action advances action. What stands in the way becomes the way.', who: 'Marcus Aurelius' },
  { id: 'qqIOlje2b9g', photo: 'photo-1566840021279-9713abd97c05', kind: 'Nature', title: 'A tarn below Devil\'s Knuckles', place: 'Southern Drakensberg, KwaZulu-Natal', by: 'Arthur Hickinbotham', user: 'arthurhick', size: '5184 × 2912', line: 'The Drakensberg has stood for 180 million years. Build things that last.' },
  { id: 'L6EP96_w1Fc', photo: 'photo-1563656157432-67560011e209', kind: 'Nature', title: 'Table Mountain from the beach at sunset', place: 'Cape Town', by: 'Brent Ninaber', user: 'brentninaber', size: '4800 × 2700', line: 'Table Mountain is older than the Himalayas. Patience builds mountains.' },
  { id: '9VTU2GoJPcg', photo: 'photo-1566840021286-b26a2e522c7e', kind: 'Nature', title: 'Thaba Ntsu', place: 'Southern Drakensberg, KwaZulu-Natal', by: 'Arthur Hickinbotham', user: 'arthurhick', size: '5184 × 2912', line: 'Life is like riding a bicycle. To keep your balance, you must keep moving.', who: 'Albert Einstein' },
  { id: 'i1el7Rtl-UY', photo: 'photo-1730234350694-1f8716098f8a', kind: 'Nature', title: 'Oudekraal and the Twelve Apostles', place: 'Cape Town', by: 'Martijn Vonk', user: 'vonkm737', size: '6000 × 4000', line: 'Not all those who wander are lost.', who: 'J.R.R. Tolkien, born in Bloemfontein' },
  { id: 'JE56S222Rw0', photo: 'photo-1580644906000-6e953181e153', kind: 'Nature', title: 'Fynbos in flower on the mountain', place: 'Table Mountain, Cape Town', by: 'Tobias Reich', user: 'electerious', size: '6000 × 4000', line: 'The Cape Floral Kingdom is the smallest of the world\'s six, and the richest. Size was never the point.' },
  /* S23 · Raptor H21 (29 Nov): more, so a month is never last month again -- see draftMonthRows. */
  { id: 'o3aRlcYWYQ8', photo: 'photo-1593544523318-40c895862be3', kind: 'Nature', title: 'The Atlantic from Chapman\'s Peak', place: 'Chapman\'s Peak, Cape Town', by: 'Zander R', user: 'zanderjzr', size: '4010 × 3008', line: 'A road cut into a cliff, one patient metre at a time. That is how the hard ones get done.' },
  { id: 'XLKU3pfHfTE', photo: 'photo-1576870341174-206d4c01cc9d', kind: 'Nature', title: 'Forest meets the sea at Tsitsikamma', place: 'Tsitsikamma National Park, Eastern Cape', by: 'Mateus Maia', user: 'mateusmaia', size: '4928 × 3264', line: 'Old forests grow by staying put. Steady work, season after season, outlasts the storms.' },
  { id: '4t_B6hVgDZk', photo: 'photo-1711881097921-a27d1bcdf243', kind: 'Nature', title: 'A leopard in the long grass', place: 'Kruger National Park, Mpumalanga', by: 'Hendrik Prinsloo', user: 'hendrikprinsza', size: '6000 × 4000', line: 'Quiet, watchful, unhurried. The best results come to those who wait for the right moment.' },
  { id: 'z0yx8Nn5AFM', photo: 'photo-1658348594886-fd39e16e66d9', kind: 'Nature', title: 'A male lion holds the gaze', place: 'Kruger National Park, Mpumalanga', by: 'Ian Mackey', user: 'ianmackey', size: '7761 × 5177', line: 'Calm confidence comes from knowing your ground. Know the file, and the call takes care of itself.' },
  { id: 'ukeZu9mSEk0', photo: 'photo-1682354671040-397b79ca492e', kind: 'Nature', title: 'Elephants on the move', place: 'Berg-en-Dal, Kruger National Park', by: 'Ludovico Di Giorgi', user: 'ludo_dg10', size: '6000 × 4000', line: 'The herd moves at the pace of its slowest member, and arrives together. So do we.' },
  { id: 'dwI6vooERtE', photo: 'photo-1542878909-b444d587c249', kind: 'Nature', title: 'Layers of the Drakensberg', place: 'Drakensberg, KwaZulu-Natal', by: 'Mark Harpur', user: 'luckybeanz', size: '5184 × 3456', line: 'Up before the sun for the view. Early starts are quiet, and quiet work is good work.' },
  { id: 'SBh_SE0_zwQ', photo: 'photo-1662562045242-ceccf7094c09', kind: 'Nature', title: 'The valley below Sani Pass', place: 'Sani Pass, KwaZulu-Natal', by: 'Tristan Joubert', user: 't_j046748', size: '4032 × 3024', line: 'Every steep climb is just a long list of switchbacks. Take the next one, then the next.' },
  { id: 'PAZMLdk7q-I', photo: 'photo-1641566403725-00dcaa346fae', kind: 'Nature', title: 'Namaqualand daisies in bloom', place: 'West Coast National Park, Western Cape', by: 'Amy Harrison', user: 'amy_harrison', size: '8100 × 5400', line: 'A dry season, then a field of colour. Patience pays out, sometimes all at once.' },
  { id: 'R71hlKSXbbg', photo: 'photo-1597738818691-a6d49db974b1', kind: 'Nature', title: 'The Olifants River from above', place: 'Cederberg, Western Cape', by: 'blouberg_adventurer', user: 'blouberg_adventurer', size: '4000 × 2250', line: 'A river finds its way round every rock. Keep moving, keep flowing, keep finding a way.' },
  { id: '5P9cq9RjqI8', photo: 'photo-1663500898288-e250f7054c16', kind: 'Nature', title: 'African penguins at Boulders Beach', place: 'Boulders Beach, Cape Peninsula', by: 'Joshua Kettle', user: 'joshuakettle', size: '5028 × 2828', line: 'They stand together against the wind. A good team makes the cold days lighter.' },
  { id: 'RtVH-cjP0KQ', photo: 'photo-1663581478092-ca436462d8ee', kind: 'Nature', title: 'The lighthouse at Cape Point', place: 'Cape Point, Western Cape', by: 'Joshua Kettle', user: 'joshuakettle', size: '6240 × 4160', line: 'A lighthouse does one job, every night, without fail. Reliability is its own kind of light.' },
  { id: 'Ue6fkBTTlNI', photo: 'photo-1535744288776-15301c1a0676', kind: 'Nature', title: 'Blue water from the Lion\'s Head trail', place: 'Lion\'s Head, Cape Town', by: 'Bruno Wolff', user: 'mrbrunowolff', size: '4912 × 3264', line: 'The view is the reward for the climb. Finish what you start and look back with pride.' },
  { id: 'sKn-Yy4BRtY', photo: 'photo-1523612192437-66de9804ac3c', kind: 'Nature', title: 'Green walls of Blyde River Canyon', place: 'Blyde River Canyon, Mpumalanga', by: 'Ashim D’Silva', user: 'randomlies', size: '4896 × 3264', line: 'Water carved this canyon one drop at a time. Small, honest effort adds up to something great.' },
  { id: 'SS45NoRZOf8', photo: 'photo-1580677076287-77d9eb0d5893', kind: 'Nature', title: 'The Heads at Knysna', place: 'Knysna, Western Cape', by: 'Meelan Bawjee', user: 'milodude', size: '8282 × 4505', line: 'Two headlands, one narrow way through. Find the opening, steer steady, and keep going.' },
  { id: 'mgdButo-K3k', photo: 'photo-1696806589051-3a212a9cb2c4', kind: 'Nature', title: 'Table Mountain seen from Lion\'s Head', place: 'Lion\'s Head, Cape Town', by: 'Simon Hermans', user: 'saimun81', size: '4204 × 2803', line: 'A mountain does not hurry and does not move. Be the steady presence people can rely on.' },
  { id: 'huXZH43-qiw', photo: 'photo-1541330661065-b31855a1f31e', kind: 'Nature', title: 'A leopard cub mid-yawn', place: 'Sabi Sands, Mpumalanga', by: 'Kurt Cotoaga', user: 'kydroon', size: '5760 × 3840', line: 'Even the strongest start small. Grow a little every day and the strength takes care of itself.' },
  /* PEOPLE -- about a third. */
  { id: 'l_YNobbDYJk', photo: 'photo-1497271679421-ce9c3d6a31da', kind: 'People', title: 'People of Mamelodi', place: 'Pretoria', by: 'Mpumelelo Macu', user: 'mpumelelomacu', size: '4175 × 2783', line: 'Do what you can, with what you have, where you are.', who: 'Theodore Roosevelt' },
  { id: 'FnrFx_UMebQ', photo: 'photo-1580737123512-b720ac34049a', kind: 'People', title: 'The Neighbourgoods Market', place: 'Cape Town', by: 'Sebastian Canaves', user: 'offthepath', size: '6720 × 4480', line: 'Every great business started at a table like this one: someone selling, someone buying, both coming back.' },
  { id: '3OOulcwrvr4', photo: 'photo-1565206019928-834faeacc5d2', kind: 'People', title: 'Soweto dreamers', place: 'Soweto', by: 'Naba Abolova', user: 'naba_abolova', size: '6000 × 4000', line: 'When something is important enough, you do it even if the odds are not in your favour.', who: 'Elon Musk, born in Pretoria' },
  { id: '47WZ2X0AtIg', photo: 'photo-1516273766481-41f278b6d72f', kind: 'People', title: 'Sunset from Lion\'s Head', place: 'Cape Town', by: 'Nadine Hondebrink', user: 'nhondebrink', size: '5472 × 3648', line: 'It\'s the job that\'s never started as takes longest to finish.', who: 'J.R.R. Tolkien' },
  { id: 'n9UQCavpuE4', photo: 'photo-1595239094961-6920b281336a', kind: 'People', title: 'A happy moment', place: 'Johannesburg', by: 'Nqobile Vundla', user: 'nqoe', size: '5000 × 3334', line: 'Good work, done honestly, is something to smile about.' },
  { id: '2SDg8RmOfVg', photo: 'photo-1504293424273-dd6b2465e6b5', kind: 'People', title: 'Skating the city', place: 'Johannesburg', by: 'Keenan Constance', user: 'keenangrams', size: '2738 × 1825', line: 'Balance, speed and nerve. The city rewards all three.' },
  { id: 'hqvWruD-834', photo: 'photo-1607862942389-0c0de421ea28', kind: 'People', title: 'Kasi style', place: 'Soweto', by: 'Naba Abolova', user: 'naba_abolova', size: '6000 × 4000', line: 'Use what is in front of you and make it work. That is the South African way.' },
  { id: 'axTLYW8opeU', photo: 'photo-1610722838579-e5c518249361', kind: 'People', title: 'A smile', place: 'Gauteng', by: 'Steward Masweneng', user: 'stewardesign', size: '4928 × 3264', line: 'We can achieve anything if we work together as one.', who: 'Siya Kolisi, Springbok captain, 2019' },
  /* S23 · Raptor H21 (29 Nov): more, so a month is never last month again -- see draftMonthRows. */
  { id: 'IhuzPxyBunQ', photo: 'photo-1604614765191-02ea6bdb941b', kind: 'People', title: 'Friends below the Soweto towers', place: 'Soweto, Johannesburg', by: 'Michael Schofield', user: 'coachpotatoes', size: '4928 × 3264', line: 'Good company makes a big task feel smaller. We go further together.' },
  { id: 'WFI8vmzXsP4', photo: 'photo-1526583547718-e88dc16de312', kind: 'People', title: 'An afternoon on a Soweto street', place: 'Soweto, Johannesburg', by: 'Marc St', user: 'marcst84', size: '4945 × 3297', line: 'Every account is a person with a story. We listen first, then we find the way forward.' },
  { id: 'LCtDPn_2aTE', photo: 'photo-1526583038916-f138f908476b', kind: 'People', title: 'Fixing the car in Maboneng', place: 'Maboneng, Johannesburg', by: 'Marc St', user: 'marcst84', size: '5472 × 3648', line: 'Roll up the sleeves and fix what is in front of you. Practical help beats perfect plans.' },
  { id: 'TNfJYG6_DJE', photo: 'photo-1639945313904-38c513d2f7d1', kind: 'People', title: 'A family day at Maponya Mall', place: 'Soweto, Johannesburg', by: 'Soweto Graphics', user: 'sowetographics', size: '5184 × 3456', line: 'Behind every payment plan is a household getting on with life. We keep that in mind.' },
  { id: 'K-mGf9qDfQ8', photo: 'photo-1633035395509-17b97792c933', kind: 'People', title: 'Boys skating in Soshanguve', place: 'Soshanguve, Gauteng', by: 'Thakhani Siphuma', user: 'thakhani', size: '5184 × 3456', line: 'Fall, get up, try again. Persistence is learned young and never stops paying off.' },
  { id: 'CBHOqI-UMOY', photo: 'photo-1520546598172-edd5349dbbc0', kind: 'People', title: 'A young face in Bo-Kaap', place: 'Bo-Kaap, Cape Town', by: 'Savannah Koomen', user: 'savie', size: '5184 × 3456', line: 'Bright colours, open doors. A friendly word opens more accounts than a hard one.' },
  { id: 'HLjU1z22f24', photo: 'photo-1550697101-b79d56edb5ff', kind: 'People', title: 'Walking the top of Table Mountain', place: 'Table Mountain, Cape Town', by: 'find me under the palms', user: 'makeitpoplikepinkchampagne', size: '5184 × 3456', line: 'You reach the top by walking, not by wishing. One step, one call, one file at a time.' },
  { id: 'w7NmSP9CSEo', photo: 'photo-1785934451805-3e51d28a8a20', kind: 'People', title: 'Resting on the boulders below the Twelve Apostles', place: 'Twelve Apostles, Cape Town', by: 'Anina Fetzer', user: 'takingatimeout', size: '4032 × 2268', line: 'Rest is part of the work. Come back clear-headed and the hard calls get easier.' },
  { id: 'myjNnqxJ2oc', photo: 'photo-1571636499871-3adf0dc3e9aa', kind: 'People', title: 'Swimmers in the Durban surf', place: 'Durban, KwaZulu-Natal', by: 'Rowen Smith', user: 'hellosmith', size: '4752 × 3168', line: 'Meet each wave as it comes. Steady swimmers reach the shore.' },
  { id: '2498tt8b_qQ', photo: 'photo-1744972974629-daa2fdaa15ee', kind: 'People', title: 'Girls dancing with flags', place: 'South Africa', by: 'Lisa Marie Theck', user: 'lisa_marie_theck', size: '5347 × 3565', line: 'Celebrate the wins, big and small. A settled account is worth a little joy.' },
  { id: 'UWWB_KhZXJ4', photo: 'photo-1683547798053-f93f03a9fa4b', kind: 'People', title: 'Friends sharing a laugh in the kitchen', place: 'South Africa', by: 'Sweet Life', user: 'sweetlifediabetes', size: '5760 × 3840', line: 'A shared laugh lightens any load. Kindness and honesty are how we do business.' },
  { id: 'zbI9maUvcaM', photo: 'photo-1683537277115-502a6eecb6ef', kind: 'People', title: 'Friends around a wooden table', place: 'South Africa', by: 'Sweet Life', user: 'sweetlifediabetes', size: '5760 × 3840', line: 'Pull up a chair and talk it through. Most problems shrink once people sit down together.' },
  { id: 'TCAW33WUlKI', photo: 'photo-1789699573706-03af74e355db', kind: 'People', title: 'Colleagues dressed up to celebrate together', place: 'Thongaland, KwaZulu-Natal', by: 'Version Lens', user: 'versionlens9411', size: '6016 × 4016', line: 'A team that celebrates together works better together. Mark the milestones you reach.' },
  { id: 'KbLFgkkVEVI', photo: 'photo-1606307850895-43c29221d5ba', kind: 'People', title: 'A quiet moment on the rocks at Clifton', place: 'Clifton, Cape Town', by: 'Teddy Jansen', user: 'teddyjansen', size: '4896 × 3264', line: 'Pause, breathe, look at how far you have come. Then pick up the next file with fresh eyes.' },
  /* CITY -- about a quarter. */
  { id: 'iAsUCcNUpGI', photo: 'photo-1604348489791-f95132c5d8c0', kind: 'City', title: 'Joburg skyline at dawn', place: 'Johannesburg', by: 'Steffen Lemmerzahl', user: 'steffen_l', size: '5368 × 3579', line: 'Egoli, the city of gold, was built by people who got up before the sun.' },
  { id: 'fx0V31EtZls', photo: 'photo-1679128991854-77953a560856', kind: 'City', title: 'Sea Point from Lion\'s Head at sunset', place: 'Cape Town', by: 'Waldo Piater', user: 'waldopiater', size: '4608 × 3072', line: 'Let us live and strive for freedom, in South Africa our land.', who: 'Nkosi Sikelel\' iAfrika' },
  { id: '_h-L45TSmGM', photo: 'photo-1636706519609-988babca3dd5', kind: 'City', title: 'Johannesburg at golden hour', place: 'Johannesburg', by: 'Simon Hurry', user: 'bullterriere', size: '5186 × 3140', line: 'Johannesburg was a goldfield in 1886. Look at it now. Start somewhere.' },
  { id: 'rfQwBKfG0xE', photo: 'photo-1656776832783-c1671a7ad521', kind: 'City', title: 'Durban across the water', place: 'Durban', by: 'Weyland Swart', user: 'weylandswart', size: '5184 × 3456', line: 'Warm water, hard work and early mornings. Durban knows how to do a day.' },
  { id: 'C_cOkO1AO4w', photo: 'photo-1668533530587-b01d25dd90a2', kind: 'City', title: 'Simmonds Street', place: 'Johannesburg', by: 'Ngcali Alexa Magopeni', user: 'alexa_thecreative', size: '4128 × 2322', line: 'Every tower on this street was a plan on paper first.' },
  { id: 'h5aF8jYW5XU', photo: 'photo-1747558510377-2b383597e1d1', kind: 'City', title: 'Durban from North Beach pier', place: 'Durban', by: 'Marlin Clark', user: 'marlinclark', size: '5184 × 3500', line: 'End the day better than you started it.' },
  /* S23 · Raptor H21 (29 Nov): more, so a month is never last month again -- see draftMonthRows. */
  { id: 'xvJVDUoGpoU', photo: 'photo-1577948000111-9c970dfe3743', kind: 'City', title: 'Johannesburg from above', place: 'Johannesburg, Gauteng', by: 'Clodagh Da Paixao', user: 'picsbylikesoda', size: '4032 × 3024', line: 'A city built on hard work. We bring that same energy to every file, every day.' },
  { id: 'Pwo18X0cMvM', photo: 'photo-1637459297091-7fe9bc76b745', kind: 'City', title: 'The Sandton skyline', place: 'Sandton, Johannesburg', by: 'Jolame Chirwa', user: 'jalome', size: '4000 × 2250', line: 'Towers go up floor by floor. Big results are built from small, solid steps.' },
  { id: 'eiS5zH7G0L8', photo: 'photo-1600168092637-6ef310988576', kind: 'City', title: 'A morning on Church Square', place: 'Church Square, Pretoria', by: 'Kyle-Philip Coulson', user: 'kp_coulson', size: '4005 × 2668', line: 'Order, process, fairness. Doing it properly is always the quickest way in the end.' },
  { id: 'itLAJo5IWP4', photo: 'photo-1682065936841-6bb7f68207b7', kind: 'City', title: 'Beach and skyline at Durban', place: 'Durban Beachfront, KwaZulu-Natal', by: 'Olivia Pedler', user: 'oliviapedler', size: '4497 × 2708', line: 'Where the city meets the sea, the tide keeps coming. So does our follow-up.' },
  { id: 'r6beCefFwD8', photo: 'photo-1591742708307-ce49d19450d4', kind: 'City', title: 'Cape Town from the air', place: 'Cape Town, Western Cape', by: 'Sharaan Muruvan', user: 'sharaan', size: '4032 × 3024', line: 'Step back and see the whole picture. Clarity comes from perspective.' },
  { id: 'XrNKe8VLMRo', photo: 'photo-1570527141186-e391a3914c42', kind: 'City', title: 'Colourful houses of Bo-Kaap', place: 'Bo-Kaap, Cape Town', by: 'Madiba.de African Inspiration', user: 'madibade', size: '5184 × 3456', line: 'Every door a different colour, every client a different story. We treat each one with care.' },
  { id: 'd_hu_nASUhU', photo: 'photo-1542877332-12caa90d23e2', kind: 'City', title: 'Sundowners over Sea Point', place: 'Sea Point, Cape Town', by: 'Tim Johnson', user: 'timalanjohnson', size: '6000 × 4000', line: 'End the day knowing you gave it your best. Tomorrow starts fresh.' },
  { id: 'HO1v7-DRy8k', photo: 'photo-1658636859097-1f20d2ffd45c', kind: 'City', title: 'Sunrise on Shark Rock Pier', place: 'Hobie Beach, Gqeberha', by: 'Gregory Fullard', user: 'gregfullard', size: '5880 × 3920', line: 'First light, first walk, first call. Early effort sets the tone for the whole day.' },
  { id: 'ime_dBOnmwY', photo: 'photo-1740480678649-8e235dd58a8f', kind: 'City', title: 'Boats in Kalk Bay Harbour', place: 'Kalk Bay, Cape Town', by: 'M Lagan', user: 'laganmary', size: '4000 × 3000', line: 'The boats go out in every weather and come home with the catch. Show up, every day.' },
  { id: 'CK4lmNRd7es', photo: 'photo-1729766124507-9582f2aa9a19', kind: 'City', title: 'Johannesburg from Constitution Hill', place: 'Constitution Hill, Johannesburg', by: 'Asher Pardey', user: 'asherpardey', size: '6440 × 4293', line: 'A view of the city from a place built on fairness. Firm, fair and honest is how we work.' },
]

/*
 * THE ROTATION: every photograph, the three kinds SPREAD through it rather than in runs -- each kind's photographs are
 * placed at even intervals across the cycle (the n-th of k at (n + 0.5) / k), so a fortnight of mountains never comes
 * before a week of streets. The elephant opens it (Stephan, 31 Oct: "For today ... start with the elephant").
 */
function spread(photos: PortalPhoto[]): PortalPhoto[] {
  const at = new Map<PortalPhoto, number>()
  for (const kind of ['Nature', 'People', 'City'] as const) {
    const ofKind = photos.filter((p) => p.kind === kind)
    ofKind.forEach((p, i) => at.set(p, (i + 0.5) / ofKind.length + (kind === 'Nature' ? -0.001 : kind === 'People' ? 0 : 0.001)))
  }
  return [...photos].sort((a, b) => (at.get(a) as number) - (at.get(b) as number))
}
export const PORTAL_ROTATION: PortalPhoto[] = spread(PORTAL_PHOTOS)

const FALLBACK = '/brand/portal-photo.webp'
/* The day the rotation counts from: 31 Oct 2026, the elephant's day. */
const START = Date.UTC(2026, 9, 31)

/** The photograph for a Johannesburg day (yyyy-mm-dd): the same for everyone that day, the next one tomorrow. */
export function photoOfTheDay(day: string): PortalPhoto {
  const [y, m, d] = day.split('-').map(Number)
  const days = Math.round((Date.UTC(y, m - 1, d) - START) / 86_400_000)
  const n = PORTAL_ROTATION.length
  return PORTAL_ROTATION[((days % n) + n) % n]
}

/** The photograph's address at a width; the app's own copy where there is one. */
export function portalPhotoUrl(p: PortalPhoto, width: number): string {
  return p.local ?? `https://images.unsplash.com/${p.photo}?ixlib=rb-4.1.0&auto=format&fit=max&q=80&w=${width}`
}

/** As a CSS background: the photograph framed at `position`, with Llandudno underneath for a day Unsplash fails. */
export function portalPhotoLayer(p: PortalPhoto, width: number, position = 'center', underlay = true): string {
  const own = `url('${portalPhotoUrl(p, width)}') ${position} / cover no-repeat`
  /* `underlay` false where the caller has already seen the photograph arrive (themes.applyDayPhoto, S19): Llandudno
     underneath is then only a second picture to flash while the first one decodes. */
  return p.local || !underlay ? own : `${own}, url('${FALLBACK}') center / cover no-repeat`
}

export function photoCredit(p: PortalPhoto) {
  return {
    name: p.by,
    profile: `https://unsplash.com/@${p.user}?utm_source=raptor&utm_medium=referral`,
    unsplash: 'https://unsplash.com/?utm_source=raptor&utm_medium=referral',
  }
}

/**
 * A moment's day in Johannesburg, yyyy-mm-dd -- the rotation's day. The CALLER passes the moment: a browser passes
 * clockNow() (so the staging clock moves the photograph with everything else), the server passes the real time. This
 * file reads no clock of its own (check-staging-clock).
 */
export function johannesburgToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** A small copy of the day's photograph, to ask whether Unsplash is serving it (the dashboards' and the server's check). */
export function portalPhotoProbe(p: PortalPhoto): string {
  return portalPhotoUrl({ ...p, local: undefined }, 64)
}

/*
 * THE DAY'S LOOK, APPROVED A MONTH AT A TIME (S16, 31 Oct). Stephan, at the elephant: "as the picture changes, we're
 * going to have to move the script ... pre-choose everything and approve it ... exactly how it's going to look ... for
 * the month" -- "any administrator can approve it". A look is a photograph PLUS how it is shown: where it is framed in
 * the wide band and in the tall sign-in panel, which side the words sit, how dark the shade is under them, and the line.
 * The table is public.portal_day_looks; the screen is /portal-looks.
 *
 * ONLY AN APPROVED LOOK IS SHOWN. A day with no approved row gets LLANDUDNO_LOOK -- the app's own photograph, whose
 * framing is known -- so nothing unchecked reaches a client. lookFromRow is the one place that decides it, for the
 * portal (through its server), the Bredell Ferreira skin and the dashboards' warning alike.
 */
export interface DayLookRow {
  day: string
  photo_id: string
  band_x: number
  band_y: number
  signin_x: number
  signin_y: number
  text_side: 'left' | 'right'
  shade: number
  line: string | null
  who: string | null
  approved_at: string | null
  approved_by?: string | null
}

export interface DayLook {
  photo: PortalPhoto
  band: { x: number; y: number }
  signin: { x: number; y: number }
  side: 'left' | 'right'
  shade: number
  line: string
  who?: string
  approved: boolean
}

export const LLANDUDNO = PORTAL_PHOTOS.find((p) => p.id === 'eU6Da03AsUQ') as PortalPhoto

export const LLANDUDNO_LOOK: DayLook = {
  photo: LLANDUDNO, band: { x: 50, y: 46 }, signin: { x: 38, y: 50 }, side: 'left', shade: 0.82,
  line: LLANDUDNO.line, who: LLANDUDNO.who, approved: false,
}

export function photoById(id: string): PortalPhoto | undefined {
  return PORTAL_PHOTOS.find((p) => p.id === id)
}

/** The look a day shows: its row if that row is APPROVED and names a photograph we have, Llandudno otherwise. */
export function lookFromRow(row: DayLookRow | null | undefined): DayLook {
  if (!row || !row.approved_at) return LLANDUDNO_LOOK
  const photo = photoById(row.photo_id)
  if (!photo) return LLANDUDNO_LOOK
  return {
    photo,
    band: { x: Number(row.band_x), y: Number(row.band_y) },
    signin: { x: Number(row.signin_x), y: Number(row.signin_y) },
    side: row.text_side === 'right' ? 'right' : 'left',
    shade: Math.min(1, Math.max(0, Number(row.shade))),
    line: row.line?.trim() || photo.line,
    who: row.line?.trim() ? (row.who?.trim() || undefined) : photo.who,
    approved: true,
  }
}

/** A fresh, unapproved row for a day: the rotation's photograph for it, framed in the middle, words on the left. */
export function draftRowFor(day: string): DayLookRow {
  const p = photoOfTheDay(day)
  return { day, photo_id: p.id, band_x: 50, band_y: 50, signin_x: 50, signin_y: 50, text_side: 'left', shade: 0.8, line: null, who: null, approved_at: null }
}

/*
 * A MONTH'S DRAFTS, NONE OF LAST MONTH'S PHOTOGRAPHS (S23 · Raptor H21). Stephan, 29 Nov: "the pictures that were
 * supposed to set for the month for the backgrounds was the same pictures used for last month. I mean, can't we have
 * some new shit?" With 24 photographs and a 30-day month, the rotation could not help repeating; and drafting each day
 * off photoOfTheDay alone knew nothing of what last month (or this one) already showed. So each empty day takes its
 * rotation photograph if that is fresh, otherwise the next fresh one along the rotation -- fresh meaning not used in
 * `recent` (last month's days, and this month's own approved or drafted days) and not given to an earlier day of this
 * fill. Only when every photograph is spent does a repeat come back, and then the rotation's own choice.
 */
/** Every day of a month (yyyy-mm), as yyyy-mm-dd. */
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

export function draftMonthRows(emptyDays: string[], recent: Iterable<string>, never: Iterable<string> = []): DayLookRow[] {
  const used = new Set(recent)
  /* TURNED DOWN IS NEVER (S23, 2 Dec; Stephan: "if I don't agree with anything, it should go and look for other ones").
     A rejected photograph is skipped even when every other one is spent -- a repeat is better than one he said no to. */
  const no = new Set(never)
  const n = PORTAL_ROTATION.length
  return [...emptyDays].sort().map((day) => {
    const start = PORTAL_ROTATION.indexOf(photoOfTheDay(day))
    let pick: PortalPhoto | undefined
    let fallback: PortalPhoto | undefined
    for (let i = 0; i < n; i += 1) {
      const p = PORTAL_ROTATION[(start + i) % n]
      if (no.has(p.id)) continue
      fallback ??= p
      if (!used.has(p.id)) { pick = p; break }
    }
    const chosen = pick ?? fallback ?? PORTAL_ROTATION[start]
    used.add(chosen.id)
    return { ...draftRowFor(day), photo_id: chosen.id }
  })
}

/** The wide band's background: a shade from the words' side, the photograph framed where it was approved. */
export function bandBackground(look: DayLook, width = 3200, underlay = true): string {
  const a = look.shade
  const toward = look.side === 'left' ? '90deg' : '270deg'
  const shade = `linear-gradient(${toward}, rgba(16,31,44,${a}) 0%, rgba(16,31,44,${(a * 0.66).toFixed(2)}) 30%, rgba(16,31,44,${(a * 0.15).toFixed(2)}) 58%, rgba(16,31,44,0) 80%)`
  return `${shade}, ${portalPhotoLayer(look.photo, width, `${look.band.x}% ${look.band.y}%`, underlay)}`
}

/** The tall sign-in panel's background: darker towards the foot, where its words are. */
export function signinBackground(look: DayLook, width = 2400): string {
  const a = look.shade
  const shade = `linear-gradient(180deg, rgba(16,31,44,${(a * 0.36).toFixed(2)}) 0%, rgba(16,31,44,${(a * 0.12).toFixed(2)}) 35%, rgba(16,31,44,${(a * 0.95).toFixed(2)}) 78%, rgba(16,31,44,${Math.min(1, a * 1.12).toFixed(2)}) 100%)`
  return `${shade}, ${portalPhotoLayer(look.photo, width, `${look.signin.x}% ${look.signin.y}%`)}`
}
