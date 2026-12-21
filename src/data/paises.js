// Países del WhatsApp (21-dic-2026): los 200 de la lista con buscador (src/scripts/desplegable-pais.js). Cada uno se
// identifica por su código ISO de dos letras y no por el número: varios comparten número (+1, +7, +39). Los nombres
// son los de Intl.DisplayNames en español, fijados aquí para que no cambien con el navegador.
const LISTA = [
  ['AF', 'Afganistán', '93'], ['AL', 'Albania', '355'], ['DE', 'Alemania', '49'], ['AD', 'Andorra', '376'],
  ['AO', 'Angola', '244'], ['AG', 'Antigua y Barbuda', '1'], ['SA', 'Arabia Saudí', '966'],
  ['DZ', 'Argelia', '213'], ['AR', 'Argentina', '54'], ['AM', 'Armenia', '374'], ['AU', 'Australia', '61'],
  ['AT', 'Austria', '43'], ['AZ', 'Azerbaiyán', '994'], ['BS', 'Bahamas', '1'], ['BD', 'Bangladés', '880'],
  ['BB', 'Barbados', '1'], ['BH', 'Baréin', '973'], ['BE', 'Bélgica', '32'], ['BZ', 'Belice', '501'],
  ['BJ', 'Benín', '229'], ['BY', 'Bielorrusia', '375'], ['BO', 'Bolivia', '591'],
  ['BA', 'Bosnia y Herzegovina', '387'], ['BW', 'Botsuana', '267'], ['BR', 'Brasil', '55'], ['BN', 'Brunéi', '673'],
  ['BG', 'Bulgaria', '359'], ['BF', 'Burkina Faso', '226'], ['BI', 'Burundi', '257'], ['BT', 'Bután', '975'],
  ['CV', 'Cabo Verde', '238'], ['KH', 'Camboya', '855'], ['CM', 'Camerún', '237'], ['CA', 'Canadá', '1'],
  ['QA', 'Catar', '974'], ['TD', 'Chad', '235'], ['CZ', 'Chequia', '420'], ['CL', 'Chile', '56'],
  ['CN', 'China', '86'], ['CY', 'Chipre', '357'], ['VA', 'Ciudad del Vaticano', '39'], ['CO', 'Colombia', '57'],
  ['KM', 'Comoras', '269'], ['CG', 'Congo', '242'], ['KP', 'Corea del Norte', '850'], ['KR', 'Corea del Sur', '82'],
  ['CI', 'Costa de Marfil', '225'], ['CR', 'Costa Rica', '506'], ['HR', 'Croacia', '385'], ['CU', 'Cuba', '53'],
  ['DK', 'Dinamarca', '45'], ['DM', 'Dominica', '1'], ['EC', 'Ecuador', '593'], ['EG', 'Egipto', '20'],
  ['SV', 'El Salvador', '503'], ['AE', 'Emiratos Árabes Unidos', '971'], ['ER', 'Eritrea', '291'],
  ['SK', 'Eslovaquia', '421'], ['SI', 'Eslovenia', '386'], ['ES', 'España', '34'], ['US', 'Estados Unidos', '1'],
  ['EE', 'Estonia', '372'], ['SZ', 'Esuatini', '268'], ['ET', 'Etiopía', '251'], ['PH', 'Filipinas', '63'],
  ['FI', 'Finlandia', '358'], ['FJ', 'Fiyi', '679'], ['FR', 'Francia', '33'], ['GA', 'Gabón', '241'],
  ['GM', 'Gambia', '220'], ['GE', 'Georgia', '995'], ['GH', 'Ghana', '233'], ['GD', 'Granada', '1'],
  ['GR', 'Grecia', '30'], ['GT', 'Guatemala', '502'], ['GN', 'Guinea', '224'], ['GQ', 'Guinea Ecuatorial', '240'],
  ['GW', 'Guinea-Bisáu', '245'], ['GY', 'Guyana', '592'], ['HT', 'Haití', '509'], ['HN', 'Honduras', '504'],
  ['HK', 'Hong Kong', '852'], ['HU', 'Hungría', '36'], ['IN', 'India', '91'], ['ID', 'Indonesia', '62'],
  ['IQ', 'Irak', '964'], ['IR', 'Irán', '98'], ['IE', 'Irlanda', '353'], ['IS', 'Islandia', '354'],
  ['MH', 'Islas Marshall', '692'], ['SB', 'Islas Salomón', '677'], ['IL', 'Israel', '972'], ['IT', 'Italia', '39'],
  ['JM', 'Jamaica', '1'], ['JP', 'Japón', '81'], ['JO', 'Jordania', '962'], ['KZ', 'Kazajistán', '7'],
  ['KE', 'Kenia', '254'], ['KG', 'Kirguistán', '996'], ['KI', 'Kiribati', '686'], ['XK', 'Kosovo', '383'],
  ['KW', 'Kuwait', '965'], ['LA', 'Laos', '856'], ['LS', 'Lesoto', '266'], ['LV', 'Letonia', '371'],
  ['LB', 'Líbano', '961'], ['LR', 'Liberia', '231'], ['LY', 'Libia', '218'], ['LI', 'Liechtenstein', '423'],
  ['LT', 'Lituania', '370'], ['LU', 'Luxemburgo', '352'], ['MO', 'Macao', '853'],
  ['MK', 'Macedonia del Norte', '389'], ['MG', 'Madagascar', '261'], ['MY', 'Malasia', '60'],
  ['MW', 'Malaui', '265'], ['MV', 'Maldivas', '960'], ['ML', 'Mali', '223'], ['MT', 'Malta', '356'],
  ['MA', 'Marruecos', '212'], ['MU', 'Mauricio', '230'], ['MR', 'Mauritania', '222'], ['MX', 'México', '52'],
  ['FM', 'Micronesia', '691'], ['MD', 'Moldavia', '373'], ['MC', 'Mónaco', '377'], ['MN', 'Mongolia', '976'],
  ['ME', 'Montenegro', '382'], ['MZ', 'Mozambique', '258'], ['MM', 'Myanmar (Birmania)', '95'],
  ['NA', 'Namibia', '264'], ['NR', 'Nauru', '674'], ['NP', 'Nepal', '977'], ['NI', 'Nicaragua', '505'],
  ['NE', 'Níger', '227'], ['NG', 'Nigeria', '234'], ['NO', 'Noruega', '47'], ['NZ', 'Nueva Zelanda', '64'],
  ['OM', 'Omán', '968'], ['NL', 'Países Bajos', '31'], ['PK', 'Pakistán', '92'], ['PW', 'Palaos', '680'],
  ['PA', 'Panamá', '507'], ['PG', 'Papúa Nueva Guinea', '675'], ['PY', 'Paraguay', '595'], ['PE', 'Perú', '51'],
  ['PL', 'Polonia', '48'], ['PT', 'Portugal', '351'], ['PR', 'Puerto Rico', '1'], ['GB', 'Reino Unido', '44'],
  ['CF', 'República Centroafricana', '236'], ['CD', 'República Democrática del Congo', '243'],
  ['DO', 'República Dominicana', '1'], ['RW', 'Ruanda', '250'], ['RO', 'Rumanía', '40'], ['RU', 'Rusia', '7'],
  ['WS', 'Samoa', '685'], ['KN', 'San Cristóbal y Nieves', '1'], ['SM', 'San Marino', '378'],
  ['VC', 'San Vicente y las Granadinas', '1'], ['LC', 'Santa Lucía', '1'], ['ST', 'Santo Tomé y Príncipe', '239'],
  ['SN', 'Senegal', '221'], ['RS', 'Serbia', '381'], ['SC', 'Seychelles', '248'], ['SL', 'Sierra Leona', '232'],
  ['SG', 'Singapur', '65'], ['SY', 'Siria', '963'], ['SO', 'Somalia', '252'], ['LK', 'Sri Lanka', '94'],
  ['ZA', 'Sudáfrica', '27'], ['SD', 'Sudán', '249'], ['SS', 'Sudán del Sur', '211'], ['SE', 'Suecia', '46'],
  ['CH', 'Suiza', '41'], ['SR', 'Surinam', '597'], ['TH', 'Tailandia', '66'], ['TW', 'Taiwán', '886'],
  ['TZ', 'Tanzania', '255'], ['TJ', 'Tayikistán', '992'], ['PS', 'Territorios Palestinos', '970'],
  ['TL', 'Timor-Leste', '670'], ['TG', 'Togo', '228'], ['TO', 'Tonga', '676'], ['TT', 'Trinidad y Tobago', '1'],
  ['TN', 'Túnez', '216'], ['TM', 'Turkmenistán', '993'], ['TR', 'Turquía', '90'], ['TV', 'Tuvalu', '688'],
  ['UA', 'Ucrania', '380'], ['UG', 'Uganda', '256'], ['UY', 'Uruguay', '598'], ['UZ', 'Uzbekistán', '998'],
  ['VU', 'Vanuatu', '678'], ['VE', 'Venezuela', '58'], ['VN', 'Vietnam', '84'], ['YE', 'Yemen', '967'],
  ['DJ', 'Yibuti', '253'], ['ZM', 'Zambia', '260'], ['ZW', 'Zimbabue', '263'],
];

const bandera = (iso) => String.fromCodePoint(...[...iso].map((l) => 127397 + l.charCodeAt(0)));

// [bandera, nombre, código, ISO], en orden alfabético.
export const PAISES = LISTA.map(([iso, nombre, codigo]) => [bandera(iso), nombre, codigo, iso]);
export const PAIS_INICIAL = 'PE';
const POR_ISO = new Map(PAISES.map((p) => [p[3], p]));

// Los más usados por nuestros pacientes (aprobados por Alejandro el 21-dic-2026): van primero.
export const PAISES_FRECUENTES = ['PE', 'US', 'ES', 'CA', 'GB', 'CL', 'MX', 'PA'].map((iso) => POR_ISO.get(iso));

// Otras formas de llamarlos, sin tildes y en minúsculas.
const OTROS_NOMBRES = {
  US: ['eeuu', 'ee.uu', 'ee. uu', 'usa', 'eua'], GB: ['inglaterra', 'londres', 'escocia', 'gales', 'gran bretana', 'uk'],
  NL: ['holanda'], AE: ['dubai', 'abu dabi'], QA: ['qatar'], BH: ['bahrein', 'bahrain'], CZ: ['republica checa'], KR: ['corea'],
  CI: ['ivory coast', "cote d'ivoire"], SZ: ['suazilandia'], BY: ['belarus'],
};

const base = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Países que calzan con lo escrito: por nombre (que lo contenga, sin tildes), por otro nombre o por código
// («44» o «+44»). Primero los que empiezan con lo escrito. Vacío: todos.
export function buscarPaises(texto) {
  const t = base(texto);
  if (!t) return PAISES;
  const numero = t.replace(/\D/g, '');
  if (numero) return PAISES.filter(([, , c]) => c.startsWith(numero)).sort((a, b) => a[2].length - b[2].length);
  const empieza = (p) => base(p[1]).startsWith(t) || (OTROS_NOMBRES[p[3]] ?? []).some((x) => x.startsWith(t));
  return PAISES.filter((p) => base(p[1]).includes(t) || empieza(p)).sort((a, b) => empieza(b) - empieza(a));
}

// Código de una opción de la lista (ISO → «51»). Un código ya numérico, o vacío, se devuelve igual.
export const codigoDePais = (valor) => POR_ISO.get(valor)?.[2] ?? String(valor ?? '');
