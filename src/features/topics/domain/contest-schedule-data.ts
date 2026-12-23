import type { ContestSchedule } from "./contest-schedule.js";

/** The day the dates below were last looked up. */
export const contestScheduleCheckedOn = "2026-12-23";

/**
 * The 2026–2027 season in Vietnam, for the contests of the Contests page. Each round links to the page its date
 * comes from; a date its organiser has not announced, or on which other sites disagree, is left out and explained.
 */
export const contestSchedules: ContestSchedule[] = [
  { contest: "IKMC", watch: [{ url: "https://giaoduc.net.vn/ky-thi-toan-quoc-te-kangaroo-ikmc-2027-chinh-thuc-khoi-dong-post264522.gd", official: false }, { url: "https://codemath.vn/ky-thi/ikmc", official: false }], organiser: "IEG", rounds: [
    { id: "main", name: { en: "Contest", vi: "Kỳ thi" }, from: "2027-03-21", status: "announced", registerBy: "2027-01-20", note: { en: "The registration date is for schools; students can also sign up on their own at kangaroo-math.vn.", vi: "Hạn đăng ký là hạn qua trường; thí sinh tự do đăng ký tại kangaroo-math.vn." }, source: { url: "https://giaoduc.net.vn/ky-thi-toan-quoc-te-kangaroo-ikmc-2027-chinh-thuc-khoi-dong-post264522.gd", official: false } },
  ] },
  { contest: "IKSC", watch: [{ url: "https://www.iksc.vn/", official: true }], organiser: "RICE", rounds: [
    { id: "2027", name: { en: "2027 contest", vi: "Kỳ thi 2027" }, note: { en: "The organiser has not announced a 2027 date. The 2026 contest was on 19 April.", vi: "Ban tổ chức chưa công bố ngày thi 2027. Kỳ thi 2026 diễn ra ngày 19/04." }, source: { url: "https://www.iksc.vn/", official: true } },
  ] },
  { contest: "IKLC", watch: [{ url: "https://www.iklc.vn/", official: true }], organiser: "RICE", rounds: [
    { id: "2027", name: { en: "2027 contest", vi: "Kỳ thi 2027" }, note: { en: "The organiser has not announced a 2027 date.", vi: "Ban tổ chức chưa công bố ngày thi 2027." }, source: { url: "https://www.iklc.vn/", official: true } },
  ] },
  { contest: "ITMC", watch: [{ url: "https://itmc.vn/", official: true }, { url: "https://itmc.vn/2026/10/29/itmc-2027-chinh-thuc-mo-dang-ky-vong-quoc-gia/", official: true }, { url: "https://codemath.vn/ky-thi/itmc", official: false }, { url: "https://mathx.vn/tin-tuc/de-thi-itmc-cau-truc-dang-toan-cach-on-thi-itmc-2027.html", official: false }], organiser: "ITMC Vietnam", rounds: [
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-12-20", status: "announced", registerBy: "2026-11-26", format: "in-person", place: { en: "Hanoi", vi: "Hà Nội" }, source: { url: "https://itmc.vn/2026/10/29/itmc-2027-chinh-thuc-mo-dang-ky-vong-quoc-gia/", official: true } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, format: "in-person", place: { en: "Thailand", vi: "Thái Lan" }, note: { en: "The organiser gives no date. Other sites disagree: 20–24 February 2027 (mathx.vn) or 2 March 2027 (codemath.vn).", vi: "Ban tổ chức chưa nêu ngày. Các trang khác không thống nhất: 20–24/02/2027 (mathx.vn) hoặc 02/03/2027 (codemath.vn)." }, source: { url: "https://itmc.vn/2026/10/29/itmc-2027-chinh-thuc-mo-dang-ky-vong-quoc-gia/", official: true } },
  ] },
  { contest: "SEAMO", watch: [{ url: "https://seamo-official.org/page/guidelines_x", official: true }, { url: "https://codemath.vn/ky-thi/seamo", official: false }], organiser: "RICE", rounds: [
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-10-25", status: "announced", format: "either", note: { en: "Registration closed on 18 or 19 October 2026, depending on the site.", vi: "Hạn đăng ký là 18 hoặc 19/10/2026, tùy trang." }, source: { url: "https://codemath.vn/ky-thi/seamo", official: false } },
    { id: "seamo-x", name: { en: "SEAMO X (international)", vi: "SEAMO X (quốc tế)" }, from: "2027-01-16", status: "announced", format: "in-person", place: { en: "Bangkok, Thailand", vi: "Bangkok, Thái Lan" }, source: { url: "https://seamo-official.org/page/guidelines_x", official: true } },
  ] },
  { contest: "TIMO", watch: [{ url: "https://olympic.fermat.edu.vn/thong-tin-ky-thi/", official: true }, { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-timo-2026-2027/", official: true }, { url: "https://codemath.vn/ky-thi/timo", official: false }], organiser: "Fermat Education", rounds: [
    { id: "qualifying", name: { en: "Qualifying round", vi: "Vòng loại" }, from: "2026-10-10", to: "2026-10-11", status: "announced", registerBy: "2026-09-16", format: "online", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-timo-2026-2027/", official: true } },
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-12-06", status: "announced", registerBy: "2026-11-04", format: "in-person", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-timo-2026-2027/", official: true } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, from: "2027-01-29", to: "2027-01-31", status: "expected", format: "either", place: { en: "Thailand, or online in Vietnam", vi: "Thái Lan, hoặc trực tuyến tại Việt Nam" }, note: { en: "Fermat Education gives only January 2027.", vi: "Fermat Education chỉ nêu tháng 1/2027." }, source: { url: "https://codemath.vn/ky-thi/timo", official: false } },
  ] },
  { contest: "BIG BAY BEI", watch: [{ url: "https://olympic.fermat.edu.vn/thong-tin-ky-thi/", official: true }, { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-bbb-big-bay-bei-2026-2027/", official: true }, { url: "https://codemath.vn/ky-thi/bbb", official: false }], organiser: "Fermat Education", rounds: [
    { id: "qualifying", name: { en: "Qualifying round", vi: "Vòng loại" }, from: "2026-11-01", status: "announced", registerBy: "2026-10-14", format: "online", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-bbb-big-bay-bei-2026-2027/", official: true } },
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-12-20", status: "announced", registerBy: "2026-11-25", format: "online", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-bbb-big-bay-bei-2026-2027/", official: true } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, from: "2027-03-13", status: "announced", format: "either", place: { en: "Hong Kong, or online", vi: "Hồng Kông, hoặc trực tuyến" }, source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-bbb-big-bay-bei-2026-2027/", official: true } },
  ] },
  { contest: "FMO", watch: [{ url: "https://olympic.fermat.edu.vn/thong-tin-ky-thi/", official: true }, { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-fmo-2026-2027/", official: true }, { url: "https://codemath.vn/ky-thi/fmo", official: false }], organiser: "Fermat Education", rounds: [
    { id: "qualifying", name: { en: "Qualifying round", vi: "Vòng loại" }, from: "2026-07-05", status: "announced", registerBy: "2026-06-10", format: "online", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-fmo-2026-2027/", official: true } },
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-08-23", status: "announced", registerBy: "2026-07-29", format: "in-person", source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-fmo-2026-2027/", official: true } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, from: "2027-01-15", to: "2027-01-17", status: "expected", format: "in-person", place: { en: "Ho Chi Minh City", vi: "TP. Hồ Chí Minh" }, source: { url: "https://olympic.fermat.edu.vn/mo-dang-ky-ky-thi-olympic-toan-hoc-quoc-te-fmo-2026-2027/", official: true } },
  ] },
  { contest: "HKIMO", watch: [{ url: "https://olympic.fermat.edu.vn/thong-tin-ky-thi/", official: true }, { url: "https://codemath.vn/ky-thi/hkimo", official: false }], organiser: "Fermat Education", rounds: [
    { id: "qualifying", name: { en: "Qualifying round", vi: "Vòng loại" }, from: "2027-03-07", status: "expected", note: { en: "Fermat Education has not opened the 2027 season yet.", vi: "Fermat Education chưa mở mùa thi 2027." }, source: { url: "https://codemath.vn/ky-thi/hkimo", official: false } },
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2027-04-25", status: "expected", source: { url: "https://codemath.vn/ky-thi/hkimo", official: false } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, from: "2027-08-28", status: "expected", place: { en: "Hong Kong", vi: "Hồng Kông" }, source: { url: "https://codemath.vn/ky-thi/hkimo", official: false } },
  ] },
  { contest: "ASMO", watch: [{ url: "https://www.asmo.edu.vn/", official: true }, { url: "https://codemath.vn/ky-thi/asmo", official: false }], organiser: "RICE", rounds: [
    { id: "local", name: { en: "Local round", vi: "Vòng địa phương" }, from: "2026-09-27", status: "announced", registerBy: "2026-09-21", source: { url: "https://www.asmo.edu.vn/", official: true } },
    { id: "national", name: { en: "National round", vi: "Vòng quốc gia" }, from: "2026-11-22", status: "announced", source: { url: "https://www.asmo.edu.vn/", official: true } },
    { id: "international", name: { en: "International round", vi: "Vòng quốc tế" }, from: "2027-01", status: "expected", note: { en: "The organiser gives only the month; codemath.vn expects 9–10 January.", vi: "Ban tổ chức chỉ nêu tháng; codemath.vn dự kiến 09–10/01." }, source: { url: "https://www.asmo.edu.vn/", official: true } },
  ] },
  { contest: "SASMO", watch: [{ url: "https://mathx.vn/tin-tuc/tong-hop-cac-ky-thi-toan-quoc-te-2026-2027-le-phi-lich-thi-hinh-thuc.html", official: false }, { url: "https://codemath.vn/ky-thi/sasmo", official: false }], organiser: "SIMCC Vietnam (USSH, VNU-HCM)", rounds: [
    { id: "main", name: { en: "Contest", vi: "Kỳ thi" }, from: "2027-03-28", status: "expected", registerBy: "2027-02-28", format: "in-person", note: { en: "Not confirmed on the organiser's own page.", vi: "Chưa xác nhận được trên trang của ban tổ chức." }, source: { url: "https://mathx.vn/tin-tuc/tong-hop-cac-ky-thi-toan-quoc-te-2026-2027-le-phi-lich-thi-hinh-thuc.html", official: false } },
  ] },
  { contest: "AMO", watch: [{ url: "https://codemath.vn/tin-tuc/dang-ky-du-thi-toan-olympic-amo-nam-2026-2027", official: false }, { url: "https://codemath.vn/tin-tuc/tong-hop-cac-ky-thi-toan-quoc-te-olympic", official: false }], organiser: "SIMCC Vietnam (USSH, VNU-HCM)", rounds: [
    { id: "main", name: { en: "2026 contest", vi: "Kỳ thi 2026" }, registerBy: "2026-09-13", note: { en: "No exact exam date found; other sites expect about October 2026.", vi: "Chưa tìm thấy ngày thi chính xác; các trang khác dự kiến khoảng tháng 10/2026." }, source: { url: "https://codemath.vn/tin-tuc/dang-ky-du-thi-toan-olympic-amo-nam-2026-2027", official: false } },
  ] },
  { contest: "IMAS", watch: [{ url: "https://imas.ieg.vn/", official: true }, { url: "https://codemath.vn/ky-thi/imas", official: false }], organiser: "IEG", rounds: [
    { id: "round-1", name: { en: "Round 1", vi: "Vòng 1" }, from: "2026-12-27", status: "announced", registerBy: "2026-12-04", format: "in-person", source: { url: "https://imas.ieg.vn/", official: true } },
    { id: "round-2", name: { en: "Round 2", vi: "Vòng 2" }, from: "2027-04", status: "expected", registerBy: "2027-03-21", note: { en: "The organiser gives only the month. Other sites disagree: 11 April (mathx.vn) or 18 April (codemath.vn).", vi: "Ban tổ chức chỉ nêu tháng. Các trang khác không thống nhất: 11/04 (mathx.vn) hoặc 18/04 (codemath.vn)." }, source: { url: "https://imas.ieg.vn/", official: true } },
  ] },
  { contest: "AMC", watch: [{ url: "https://www.amcvietnam.edu.vn/8", official: true }, { url: "https://www.amcvietnam.edu.vn/1012", official: true }, { url: "https://codemath.vn/ky-thi", official: false }, { url: "https://codemath.vn/ky-thi/amc", official: false }], organiser: "Edmicro (AMC 8/10/12)", rounds: [
    { id: "australian-2026", name: { en: "Australian AMC 2026", vi: "AMC Úc 2026" }, from: "2026-08-09", status: "announced", format: "in-person", source: { url: "https://codemath.vn/tin-tuc/mo-dang-ky-du-thi-amc-uc-2026-2027", official: false } },
    { id: "amc-10-12", name: { en: "AMC 10/12", vi: "AMC 10/12" }, from: "2026-11-05", status: "expected", registerBy: "2026-10-18", source: { url: "https://www.amcvietnam.edu.vn/1012", official: true } },
    { id: "amc-8", name: { en: "AMC 8", vi: "AMC 8" }, from: "2027-01-24", status: "expected", registerBy: "2027-01-04", source: { url: "https://www.amcvietnam.edu.vn/8", official: true } },
    { id: "aime", name: { en: "AIME", vi: "AIME" }, from: "2027-02", status: "expected", note: { en: "By invitation, for the top AMC 10/12 scorers.", vi: "Theo thư mời, cho thí sinh điểm cao nhất AMC 10/12." }, source: { url: "https://www.amcvietnam.edu.vn/1012", official: true } },
    { id: "australian-2027", name: { en: "Australian AMC 2027", vi: "AMC Úc 2027" }, from: "2027-08-08", status: "expected", source: { url: "https://codemath.vn/ky-thi", official: false } },
  ] },
  { contest: "VIOLYMPIC", watch: [{ url: "https://violympic.vn/", official: true }], rounds: [
    { id: "practice", name: { en: "Preliminary rounds 1–6", vi: "Sơ loại, vòng 1–6" }, from: "2026-08-25", to: "2026-10-27", status: "announced", format: "online", note: { en: "Rounds open on 25 August, 1, 15 and 29 September, 13 and 27 October.", vi: "Các vòng mở ngày 25/08, 01/09, 15/09, 29/09, 13/10 và 27/10." }, source: { url: "https://cdn.thuvienphapluat.vn/uploads/Hoidapphapluat/2026/NTKL/15102026/Li%CC%A3ch%20thi%20Violympic%202026-2027.pdf", official: true } },
    { id: "school", name: { en: "School round", vi: "Cấp trường" }, from: "2026-12-07", to: "2026-12-11", status: "announced", source: { url: "https://cdn.thuvienphapluat.vn/uploads/Hoidapphapluat/2026/NTKL/15102026/Li%CC%A3ch%20thi%20Violympic%202026-2027.pdf", official: true } },
    { id: "ward", name: { en: "Ward round", vi: "Cấp phường/xã" }, from: "2027-01-11", to: "2027-01-15", status: "announced", source: { url: "https://cdn.thuvienphapluat.vn/uploads/Hoidapphapluat/2026/NTKL/15102026/Li%CC%A3ch%20thi%20Violympic%202026-2027.pdf", official: true } },
    { id: "province", name: { en: "Province round", vi: "Cấp tỉnh/thành phố" }, from: "2027-02-22", to: "2027-02-26", status: "announced", source: { url: "https://cdn.thuvienphapluat.vn/uploads/Hoidapphapluat/2026/NTKL/15102026/Li%CC%A3ch%20thi%20Violympic%202026-2027.pdf", official: true } },
    { id: "national", name: { en: "National round", vi: "Cấp quốc gia" }, from: "2027-04-03", to: "2027-04-04", status: "announced", source: { url: "https://cdn.thuvienphapluat.vn/uploads/Hoidapphapluat/2026/NTKL/15102026/Li%CC%A3ch%20thi%20Violympic%202026-2027.pdf", official: true } },
  ] },
];

/** The sites round dates come from: the only ones the daily check reads and a round's source can open. */
export const contestScheduleHosts = new Set(contestSchedules.flatMap(schedule =>
  [...schedule.watch ?? [], ...schedule.rounds.map(round => round.source)].map(source => new URL(source.url).hostname)));
