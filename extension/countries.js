// Calling code → country (longest prefix wins)
const COUNTRIES = (() => {
  const list = [
    ["880","BD","Bangladesh"],["91","IN","India"],["92","PK","Pakistan"],["977","NP","Nepal"],["94","LK","Sri Lanka"],
    ["975","BT","Bhutan"],["960","MV","Maldives"],["93","AF","Afghanistan"],["95","MM","Myanmar"],
    ["966","SA","Saudi Arabia"],["971","AE","United Arab Emirates"],["974","QA","Qatar"],["965","KW","Kuwait"],
    ["968","OM","Oman"],["973","BH","Bahrain"],["962","JO","Jordan"],["961","LB","Lebanon"],["964","IQ","Iraq"],
    ["98","IR","Iran"],["90","TR","Turkey"],["972","IL","Israel"],["970","PS","Palestine"],["967","YE","Yemen"],["963","SY","Syria"],
    ["60","MY","Malaysia"],["65","SG","Singapore"],["62","ID","Indonesia"],["66","TH","Thailand"],["84","VN","Vietnam"],
    ["63","PH","Philippines"],["855","KH","Cambodia"],["856","LA","Laos"],["673","BN","Brunei"],
    ["86","CN","China"],["852","HK","Hong Kong"],["853","MO","Macau"],["886","TW","Taiwan"],["81","JP","Japan"],["82","KR","South Korea"],
    ["976","MN","Mongolia"],["7","RU","Russia/Kazakhstan"],["998","UZ","Uzbekistan"],["992","TJ","Tajikistan"],["996","KG","Kyrgyzstan"],
    ["993","TM","Turkmenistan"],["994","AZ","Azerbaijan"],["995","GE","Georgia"],["374","AM","Armenia"],
    ["44","GB","United Kingdom"],["353","IE","Ireland"],["33","FR","France"],["49","DE","Germany"],["39","IT","Italy"],
    ["34","ES","Spain"],["351","PT","Portugal"],["31","NL","Netherlands"],["32","BE","Belgium"],["41","CH","Switzerland"],
    ["43","AT","Austria"],["45","DK","Denmark"],["46","SE","Sweden"],["47","NO","Norway"],["358","FI","Finland"],
    ["48","PL","Poland"],["420","CZ","Czechia"],["421","SK","Slovakia"],["36","HU","Hungary"],["40","RO","Romania"],
    ["359","BG","Bulgaria"],["30","GR","Greece"],["357","CY","Cyprus"],["356","MT","Malta"],["385","HR","Croatia"],
    ["386","SI","Slovenia"],["381","RS","Serbia"],["380","UA","Ukraine"],["375","BY","Belarus"],["370","LT","Lithuania"],
    ["371","LV","Latvia"],["372","EE","Estonia"],["352","LU","Luxembourg"],["354","IS","Iceland"],["355","AL","Albania"],
    ["1","US","USA/Canada"],["52","MX","Mexico"],["55","BR","Brazil"],["54","AR","Argentina"],["56","CL","Chile"],
    ["57","CO","Colombia"],["51","PE","Peru"],["58","VE","Venezuela"],["593","EC","Ecuador"],["591","BO","Bolivia"],
    ["595","PY","Paraguay"],["598","UY","Uruguay"],["506","CR","Costa Rica"],["507","PA","Panama"],["53","CU","Cuba"],
    ["20","EG","Egypt"],["212","MA","Morocco"],["213","DZ","Algeria"],["216","TN","Tunisia"],["218","LY","Libya"],
    ["249","SD","Sudan"],["234","NG","Nigeria"],["233","GH","Ghana"],["254","KE","Kenya"],["255","TZ","Tanzania"],
    ["256","UG","Uganda"],["251","ET","Ethiopia"],["27","ZA","South Africa"],["263","ZW","Zimbabwe"],["260","ZM","Zambia"],
    ["221","SN","Senegal"],["225","CI","Côte d'Ivoire"],["237","CM","Cameroon"],["252","SO","Somalia"],["250","RW","Rwanda"],
    ["61","AU","Australia"],["64","NZ","New Zealand"],["679","FJ","Fiji"],
  ];
  const map = new Map(list.map(([c, iso, name]) => [c, { code: c, iso, name }]));
  return {
    of(number) {
      if (!number) return null;
      for (let len = 4; len >= 1; len--) { const c = map.get(number.slice(0, len)); if (c) return c; }
      return { code: "", iso: "", name: "Other" };
    },
  };
})();
