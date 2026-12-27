import qrcode from 'qrcode-generator';

// Dibujo de un código QR, calculado en el teléfono: el link de invitación es una llave
// del álbum y no se le entrega a ningún servicio externo.
// Devuelve { size, path }: size en módulos, path para un <Path> de SVG.
export const qrPath = (text) => {
  const qr = qrcode(0, 'M'); // 0: el tamaño lo decide el largo del texto
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(y, x)) continue;
      let run = 1;
      while (x + run < size && qr.isDark(y, x + run)) run++;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size, path };
};
