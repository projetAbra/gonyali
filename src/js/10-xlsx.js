  /* -----------------------------------------------------------------
     Classeur Excel (.xlsx) sans bibliothèque : du SpreadsheetML rangé
     dans un zip non compressé. Les numéros (SIREN, SIRET, code postal)
     restent du texte, les dates sont de vraies dates, les liens cliquables.
     ----------------------------------------------------------------- */
  var TYPE_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  var TABLE_CRC = null;
  function crc32(o) {
    if (!TABLE_CRC) {
      TABLE_CRC = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE_CRC[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < o.length; i++) crc = TABLE_CRC[(crc ^ o[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  // Zip « stocké » : en-têtes locaux, répertoire central, fin de répertoire. Noms en UTF-8 (bit 11).
  function zipStocke(fichiers, quand) {
    var enc = new TextEncoder(), d = quand || new Date();
    var heure = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var jour = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    var morceaux = [], central = [], decalage = 0;
    fichiers.forEach(function (f) {
      var nom = enc.encode(f.nom), donnees = typeof f.contenu === "string" ? enc.encode(f.contenu) : f.contenu, crc = crc32(donnees);
      var tete = new DataView(new ArrayBuffer(30));
      tete.setUint32(0, 0x04034b50, true); tete.setUint16(4, 20, true); tete.setUint16(6, 0x0800, true); tete.setUint16(8, 0, true);
      tete.setUint16(10, heure, true); tete.setUint16(12, jour, true); tete.setUint32(14, crc, true);
      tete.setUint32(18, donnees.length, true); tete.setUint32(22, donnees.length, true); tete.setUint16(26, nom.length, true); tete.setUint16(28, 0, true);
      var cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
      cd.setUint16(12, heure, true); cd.setUint16(14, jour, true); cd.setUint32(16, crc, true);
      cd.setUint32(20, donnees.length, true); cd.setUint32(24, donnees.length, true); cd.setUint16(28, nom.length, true);
      cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true); cd.setUint32(38, 0, true); cd.setUint32(42, decalage, true);
      morceaux.push(new Uint8Array(tete.buffer), nom, donnees);
      central.push(new Uint8Array(cd.buffer), nom);
      decalage += 30 + nom.length + donnees.length;
    });
    var tailleCentral = central.reduce(function (somme, x) { return somme + x.length; }, 0);
    var fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(4, 0, true); fin.setUint16(6, 0, true);
    fin.setUint16(8, fichiers.length, true); fin.setUint16(10, fichiers.length, true);
    fin.setUint32(12, tailleCentral, true); fin.setUint32(16, decalage, true); fin.setUint16(20, 0, true);
    var tout = morceaux.concat(central, [new Uint8Array(fin.buffer)]);
    var sortie = new Uint8Array(tout.reduce(function (somme, x) { return somme + x.length; }, 0)), p = 0;
    tout.forEach(function (x) { sortie.set(x, p); p += x.length; });
    return sortie;
  }
  function xmlTexte(v) {
    return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function colonneXlsx(i) { var s = ""; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  var ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  // Styles : 0 normal, 1 en-tête (blanc sur noir), 2 date, 3 décimal, 4 lien, 5 libellé gras, 6 entier.
  var STYLES_XLSX = ENTETE_XML + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0.0"/></numFmts>'
    + '<fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'
    + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
    + '<font><u/><sz val="11"/><color rgb="FF1F4E9E"/><name val="Calibri"/><family val="2"/></font>'
    + '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FF1D1D1F"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
    + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  // Une cellule selon le type de sa colonne : texte (par défaut), gras, date (AAAA-MM-JJ), decimal, entier, lien ({ url, texte }).
  function celluleXlsx(ref, v, type) {
    if (v === null || v === undefined || v === "") return "";
    if (type === "date") {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
      if (m) return '<c r="' + ref + '" s="2"><v>' + ((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000) + '</v></c>';
      type = "texte";
    }
    if ((type === "decimal" || type === "entier") && typeof v === "number" && isFinite(v)) return '<c r="' + ref + '" s="' + (type === "decimal" ? 3 : 6) + '"><v>' + v + '</v></c>';
    if (type === "nombre" && typeof v === "number" && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>';
    if (type === "lien" && v && v.url) {
      // Excel refuse une adresse de plus de 255 signes dans LIEN_HYPERTEXTE : elle reste alors en texte.
      if (String(v.url).length > 250) return celluleXlsx(ref, v.url, "texte");
      var formule = 'HYPERLINK("' + String(v.url).replace(/"/g, '""') + '","' + String(v.texte).replace(/"/g, '""') + '")';
      return '<c r="' + ref + '" s="4" t="str"><f>' + xmlTexte(formule) + '</f><v>' + xmlTexte(v.texte) + '</v></c>';
    }
    return '<c r="' + ref + '" t="inlineStr"' + (type === "gras" ? ' s="5"' : "") + '><is><t xml:space="preserve">' + xmlTexte(v) + '</t></is></c>';
  }
  function feuilleXlsx(f, rang) {
    var entete = f.entete !== false, derniere = colonneXlsx(f.colonnes.length - 1), nbLignes = f.lignes.length + (entete ? 1 : 0);
    var x = ENTETE_XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<dimension ref="A1:' + derniere + Math.max(1, nbLignes) + '"/>'
      + '<sheetViews><sheetView workbookViewId="0"' + (rang === 0 ? ' tabSelected="1"' : "") + '>'
      + (entete ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : "") + '</sheetView></sheetViews>'
      + '<sheetFormatPr defaultRowHeight="15"/><cols>'
      + f.colonnes.map(function (c, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.largeur || 14) + '" customWidth="1"/>'; }).join("")
      + '</cols><sheetData>';
    var r = 1;
    if (entete) {
      x += '<row r="1">' + f.colonnes.map(function (c, i) { return '<c r="' + colonneXlsx(i) + '1" t="inlineStr" s="1"><is><t xml:space="preserve">' + xmlTexte(c.titre) + '</t></is></c>'; }).join("") + '</row>';
      r = 2;
    }
    f.lignes.forEach(function (l) {
      x += '<row r="' + r + '">' + l.map(function (v, i) { return celluleXlsx(colonneXlsx(i) + r, v, (f.colonnes[i] || {}).type); }).join("") + '</row>';
      r++;
    });
    x += '</sheetData>';
    if (entete && f.lignes.length) x += '<autoFilter ref="A1:' + derniere + nbLignes + '"/>';
    return x + '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>';
  }
  // feuilles : [{ nom, colonnes: [{ titre, largeur, type }], lignes: [[valeur, …]], entete: false pour une feuille sans en-tête }]
  function classeurXlsx(feuilles) {
    var rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    var noms = feuilles.map(function (f) { return String(f.nom).replace(/[:\\\/?*\[\]]/g, " ").slice(0, 31); });
    var filtres = feuilles.map(function (f, i) {
      if (f.entete === false || !f.lignes.length) return "";
      return '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">' + xmlTexte("'" + noms[i].replace(/'/g, "''") + "'!$A$1:$" + colonneXlsx(f.colonnes.length - 1) + "$" + (f.lignes.length + 1)) + '</definedName>';
    }).join("");
    var classeur = ENTETE_XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + rel + '"><bookViews><workbookView/></bookViews><sheets>'
      + noms.map(function (n, i) { return '<sheet name="' + xmlTexte(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + '</sheets>'
      + (filtres ? '<definedNames>' + filtres + '</definedNames>' : "") + '</workbook>';
    var liens = ENTETE_XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + feuilles.map(function (f, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("")
      + '<Relationship Id="rId' + (feuilles.length + 1) + '" Type="' + rel + '/styles" Target="styles.xml"/></Relationships>';
    var types = ENTETE_XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + feuilles.map(function (f, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("")
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
    var racine = ENTETE_XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    var fichiers = [{ nom: "[Content_Types].xml", contenu: types }, { nom: "_rels/.rels", contenu: racine }, { nom: "xl/workbook.xml", contenu: classeur },
      { nom: "xl/_rels/workbook.xml.rels", contenu: liens }, { nom: "xl/styles.xml", contenu: STYLES_XLSX }];
    feuilles.forEach(function (f, i) { fichiers.push({ nom: "xl/worksheets/sheet" + (i + 1) + ".xml", contenu: feuilleXlsx(f, i) }); });
    return zipStocke(fichiers);
  }
