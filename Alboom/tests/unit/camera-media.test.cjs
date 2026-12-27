const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule } = require('../helpers/loadModule.cjs');

const cam = loadModule('src/utils/cameraMedia.js');
const A = 'file:///storage/emulated/0';
const verdict = (x) => cam.classifyMedia(x).verdict;

test('cámara: acepta fotos y videos de la carpeta de cámara', () => {
  // Samsung, Pixel, Xiaomi…
  assert.equal(verdict({ uri: `${A}/DCIM/Camera/20261123_101500.jpg`, filename: '20261123_101500.jpg' }), 'camera');
  assert.equal(verdict({ uri: `${A}/DCIM/Camera/20261123_101700.mp4`, mediaType: 'video' }), 'camera');
  assert.equal(verdict({ uri: `${A}/DCIM/Camera/PXL_20261123_101500123.jpg` }), 'camera');
  // Carpetas estándar DCF de otras marcas, tarjeta SD y foto suelta en DCIM
  assert.equal(verdict({ uri: `${A}/DCIM/100ANDRO/DSC_0001.JPG` }), 'camera');
  assert.equal(verdict({ uri: 'file:///storage/1A2B-3C4D/DCIM/Camera/IMG_0002.jpg' }), 'camera');
  assert.equal(verdict({ uri: `${A}/DCIM/IMG_0003.jpg` }), 'camera');
  // Ruta con espacios codificados y sin el prefijo file://
  assert.equal(verdict({ uri: `${A}/DCIM/Camera/Foto%20playa.jpg` }), 'camera');
  assert.equal(verdict({ uri: '/storage/emulated/0/DCIM/Camera/IMG_0004.jpg' }), 'camera');
  assert.equal(cam.isCameraMedia({ uri: `${A}/DCIM/Camera/IMG_0005.jpg` }), true);
});

test('cámara: el caso real, una captura de pantalla de un aviso de Google Play Protect', () => {
  const shot = {
    uri: `${A}/DCIM/Screenshots/Screenshot_20261123_221500_Google%20Play%20Store.jpg`,
    filename: 'Screenshot_20261123_221500_Google Play Store.jpg',
    mediaType: 'photo',
  };
  const r = cam.classifyMedia(shot);
  assert.equal(r.verdict, 'other');
  assert.equal(r.screenshot, true);
  assert.equal(cam.isCameraMedia(shot), false);
});

test('cámara: rechaza capturas y grabaciones de pantalla por carpeta o por nombre', () => {
  for (const uri of [
    `${A}/Pictures/Screenshots/Screenshot_2026-11-23-22-15-00.png`,
    `${A}/DCIM/Screenshots/IMG_1234.jpg`,                       // por carpeta
    `${A}/DCIM/Camera/Screenshot_20261123_221500.jpg`,           // por nombre, aunque esté en Camera
    `${A}/DCIM/Screen recordings/Screen_Recording_20261123_221500.mp4`,
    `${A}/Pictures/Capturas de pantalla/captura_1.png`,
  ]) {
    const r = cam.classifyMedia({ uri });
    assert.equal(r.verdict, 'other', uri);
    assert.equal(r.screenshot, true, uri);
  }
});

test('cámara: rechaza descargas, WhatsApp, Instagram y cualquier otra carpeta', () => {
  for (const uri of [
    `${A}/Download/factura.jpg`,
    `${A}/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images/IMG-20261120-WA0003.jpg`,
    `${A}/WhatsApp/Media/WhatsApp Video/VID-20261120-WA0007.mp4`,
    `${A}/Pictures/Instagram/IMG_20261120_180000_123.jpg`,
    `${A}/Pictures/Telegram/IMG_20261120_180000.jpg`,
    `${A}/DCIM/Facebook/FB_IMG_1700000000000.jpg`,
    `${A}/Pictures/foto_editada.jpg`,
    `${A}/Bluetooth/IMG_0001.jpg`,
  ]) {
    const r = cam.classifyMedia({ uri });
    assert.equal(r.verdict, 'other', uri);
    assert.equal(r.screenshot, false, uri);
  }
  // Un archivo de WhatsApp movido a la carpeta de cámara se reconoce por el nombre
  assert.equal(verdict({ uri: `${A}/DCIM/Camera/IMG-20261120-WA0003.jpg` }), 'other');
});

test('cámara: sin ruta (iPhone) decide el subtipo, el álbum y, como respaldo, el EXIF', () => {
  const ph = 'ph://ED7AC36B-A150-4C38-BB8C-B6D696F4F2ED/L0/001';
  // Captura de pantalla marcada por el sistema
  const shot = cam.classifyMedia({ uri: ph, filename: 'IMG_0101.PNG', mediaSubtypes: ['screenshot'] });
  assert.equal(shot.verdict, 'other');
  assert.equal(shot.screenshot, true);
  // Foto sin EXIF leído todavía: no se puede saber
  assert.equal(verdict({ uri: ph, filename: 'IMG_0102.HEIC', mediaType: 'photo' }), 'unknown');
  assert.equal(cam.isCameraMedia({ uri: ph, filename: 'IMG_0102.HEIC', mediaType: 'photo' }), false);
  // EXIF con datos de cámara, en formato iPhone y en formato Android
  assert.equal(verdict({ uri: ph, filename: 'IMG_0102.HEIC', exif: { '{TIFF}': { Make: 'Apple', Model: 'iPhone 15' } } }), 'camera');
  assert.equal(verdict({ uri: ph, filename: 'IMG_0103.JPG', exif: { '{Exif}': { FocalLength: 5.7, ExposureTime: 0.01 } } }), 'camera');
  assert.equal(verdict({ uri: 'content://media/external/images/media/55', filename: 'x.jpg', exif: { Make: 'samsung', Model: 'SM-S921B' } }), 'camera');
  // EXIF sin datos de cámara (imagen guardada desde una app o la web)
  assert.equal(verdict({ uri: ph, filename: 'IMG_0104.JPG', exif: { PixelXDimension: 1080, ColorSpace: 1 } }), 'other');
  assert.equal(verdict({ uri: ph, filename: 'IMG_0105.JPG', exif: null }), 'other');
  // Álbum de origen informado
  assert.equal(verdict({ uri: ph, filename: 'IMG_0106.JPG', albumTitle: 'WhatsApp' }), 'other');
  assert.equal(verdict({ uri: ph, filename: 'IMG_0107.JPG', albumTitle: 'Screenshots' }), 'other');
  assert.equal(verdict({ uri: ph, filename: 'IMG_0108.JPG', albumTitle: 'Camera' }), 'camera');
  // Grabación de pantalla de iPhone y video normal
  assert.equal(verdict({ uri: ph, filename: 'RPReplay_Final1700000000.MP4', mediaType: 'video' }), 'other');
  assert.equal(verdict({ uri: ph, filename: 'IMG_0109.MOV', mediaType: 'video' }), 'camera');
});

test('cámara: en iPhone la ruta DCIM/1xxAPPLE no cuenta como carpeta de cámara', () => {
  // getAssetInfoAsync entrega la ruta real, pero toda la fototeca del iPhone vive ahí
  const ios = 'file:///var/mobile/Media/DCIM/104APPLE/IMG_4321.JPG';
  assert.equal(verdict({ localUri: ios, uri: 'ph://X/L0/001', filename: 'IMG_4321.JPG' }), 'unknown');
  // Imagen guardada desde WhatsApp: sin datos de cámara en el EXIF
  assert.equal(verdict({ localUri: ios, filename: 'IMG_4321.JPG', exif: { PixelXDimension: 1200, ColorSpace: 1 } }), 'other');
  assert.equal(cam.isCameraMedia({ localUri: ios, filename: 'IMG_4321.JPG', exif: { PixelXDimension: 1200 } }), false);
  // Foto tomada con el iPhone
  assert.equal(verdict({ localUri: ios, filename: 'IMG_4322.HEIC', exif: { '{TIFF}': { Make: 'Apple' }, '{Exif}': { FocalLength: 6.8 } } }), 'camera');
  // Captura de pantalla del iPhone, por subtipo
  assert.equal(cam.classifyMedia({ localUri: ios, filename: 'IMG_4323.PNG', mediaSubtypes: ['screenshot'], exif: {} }).screenshot, true);
  // En Android una carpeta DCF normal sigue siendo de cámara
  assert.equal(verdict({ uri: 'file:///storage/emulated/0/DCIM/100ANDRO/DSC_0001.JPG' }), 'camera');
});

test('cámara: entradas vacías o raras no rompen y nunca cuentan como cámara', () => {
  for (const x of [undefined, null, {}, { uri: '' }, { uri: 42 }, { filename: 'foto.jpg' }]) {
    assert.equal(cam.isCameraMedia(x), false);
  }
  assert.equal(cam.classifyMedia({ filename: 'foto.jpg', exif: {} }).verdict, 'other');
  // Filas de la cola de subida (asset_uri / file_name / media_type)
  assert.equal(verdict({ asset_uri: `${A}/DCIM/Camera/20261123_101500.jpg`, file_name: '20261123_101500.jpg', media_type: 'photo' }), 'camera');
  assert.equal(verdict({ asset_uri: `${A}/DCIM/Screenshots/Screenshot_1.jpg`, file_name: 'Screenshot_1.jpg', media_type: 'photo' }), 'other');
});

test('cámara: carpeta de origen y EXIF, por separado', () => {
  assert.deepEqual(Array.from(cam.getSourceFolders(`${A}/DCIM/Camera/a.jpg`)), ['storage', 'emulated', '0', 'DCIM', 'Camera']);
  assert.equal(cam.getSourceFolders('ph://ABC/L0/001'), null);
  assert.equal(cam.getSourceFolders('content://media/external/images/media/55'), null);
  assert.equal(cam.isCameraFolder(['storage', 'emulated', '0', 'DCIM', 'OpenCamera']), true);
  assert.equal(cam.isCameraFolder(['storage', 'emulated', '0', 'DCIM', 'Screenshots']), false);
  assert.equal(cam.isCameraFolder(['storage', 'emulated', '0', 'Pictures', 'Camera']), false);
  assert.equal(cam.hasCameraExif({ Make: 'samsung' }), true);
  assert.equal(cam.hasCameraExif({ ImageWidth: 1080, Software: 'Android' }), false);
  assert.equal(cam.hasCameraExif(undefined), false);
});
