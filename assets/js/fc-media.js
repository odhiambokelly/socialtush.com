/* SocialTush File Converter: audio and video engine. Loaded only when needed.
 * Uses FFmpeg compiled to WebAssembly (ffmpeg.wasm, GPL-2.0-or-later core, see /assets/vendor/THIRD-PARTY-LICENSES.md).
 * The file is read straight from the visitor's disk inside a worker; nothing is uploaded. */
(function (root) {
  'use strict';
  var FC = root.FC;
  var ffP = null, ff = null, queue = Promise.resolve(), current = null, uses = 0;

  function load() {
    if (ffP) return ffP;
    ffP = import(FC.BASE + 'assets/vendor/ffmpeg/index.js').then(function (m) {
      ff = new m.FFmpeg();
      ff.on('log', function (e) { if (current) { current.log.push(e.message); if (current.log.length > 400) current.log.shift(); } });
      ff.on('progress', function (e) { if (current && current.onProgress && e.progress >= 0 && e.progress <= 1) current.onProgress(e.progress); });
      return ff.load({ coreURL: FC.BASE + 'assets/vendor/ffmpeg/ffmpeg-core.js', wasmURL: FC.BASE + 'assets/vendor/ffmpeg/ffmpeg-core.wasm' }).then(function () { return ff; });
    }).catch(function (e) {
      ffP = null;
      throw new Error('The audio and video engine could not be loaded (' + (e && e.message || 'network error') + '). Check your connection and try again.');
    });
    return ffP;
  }

  var AUDIO_CODEC = {
    mp3: ['-c:a', 'libmp3lame'], wav: ['-c:a', 'pcm_s16le'], aac: ['-c:a', 'aac', '-f', 'adts'], m4a: ['-c:a', 'aac', '-movflags', '+faststart'],
    flac: ['-c:a', 'flac'], ogg: ['-c:a', 'libvorbis'], opus: ['-c:a', 'libopus'], wma: ['-c:a', 'wmav2'], aiff: ['-c:a', 'pcm_s16be']
  };
  var LOSSLESS = { wav: 1, flac: 1, aiff: 1 };
  var CRF = { high: 20, medium: 26, low: 32 }, QV = { high: 3, medium: 6, low: 11 }, VPX = { high: 10, medium: 24, low: 40 };

  function audioArgs(target, opts) {
    var a = AUDIO_CODEC[target].slice();
    if (!LOSSLESS[target]) {
      var br = +opts.audioBitrate || (target === 'opus' ? 128 : target === 'wma' ? 160 : 192);
      if (target === 'ogg' && !opts.audioBitrate) a.push('-q:a', '6'); else a.push('-b:a', br + 'k');
    }
    var sr = +opts.sampleRate;
    if (target === 'opus') { if (sr && [8000, 12000, 16000, 24000, 48000].indexOf(sr) >= 0) a.push('-ar', String(sr)); }
    else if (sr) a.push('-ar', String(sr));
    else if (target === 'wma' || target === 'aac' || target === 'm4a' || target === 'mp3') a.push('-ar', '44100');
    if (+opts.channels === 1 || +opts.channels === 2) a.push('-ac', String(opts.channels));
    else if (target === 'mp3' || target === 'wma' || target === 'aac' || target === 'm4a' || target === 'ogg' || target === 'opus') a.push('-ac', '2');
    return a;
  }
  function scaleFilter(opts, maxW) {
    var h = +opts.resolution;
    var parts = [];
    if (+opts.fps) parts.push('fps=' + (+opts.fps));
    if (h) parts.push("scale='trunc(iw*min(1\\," + h + "/ih)/2)*2':'trunc(min(" + h + "\\,ih)/2)*2'");
    else if (maxW) parts.push("scale='trunc(min(" + maxW + "\\,iw)/2)*2':-2");
    else parts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    return parts.join(',');
  }
  function videoArgs(target, opts, hasAudio) {
    var q = opts.videoQuality || 'medium', a = [], vf = scaleFilter(opts);
    var aac = ['-c:a', 'aac', '-b:a', (+opts.audioBitrate || 128) + 'k', '-ac', '2'];
    switch (target) {
      case 'mp4': case 'm4v': case 'mov': case 'mkv':
        a = ['-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(CRF[q]), '-pix_fmt', 'yuv420p'].concat(hasAudio ? aac : ['-an']);
        if (target !== 'mkv') a.push('-movflags', '+faststart');
        break;
      case 'ts':
        a = ['-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(CRF[q]), '-pix_fmt', 'yuv420p'].concat(hasAudio ? aac : ['-an'], ['-f', 'mpegts']);
        break;
      case '3gp':
        a = ['-vf', scaleFilter({ resolution: +opts.resolution || 480, fps: opts.fps }), '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0', '-preset', 'veryfast', '-crf', String(CRF[q] + 2), '-pix_fmt', 'yuv420p'].concat(hasAudio ? ['-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2'] : ['-an']);
        break;
      case 'webm':
        a = ['-vf', vf, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-crf', String(VPX[q]), '-b:v', '2M', '-pix_fmt', 'yuv420p'].concat(hasAudio ? ['-c:a', 'libvorbis', '-q:a', '5', '-ac', '2'] : ['-an']);
        break;
      case 'avi':
        a = ['-vf', vf, '-c:v', 'mpeg4', '-q:v', String(QV[q]), '-vtag', 'xvid'].concat(hasAudio ? ['-c:a', 'libmp3lame', '-b:a', (+opts.audioBitrate || 192) + 'k', '-ar', '44100', '-ac', '2'] : ['-an']);
        break;
      case 'wmv':
        a = ['-vf', vf, '-c:v', 'wmv2', '-q:v', String(QV[q])].concat(hasAudio ? ['-c:a', 'wmav2', '-b:a', (+opts.audioBitrate || 160) + 'k', '-ar', '44100', '-ac', '2'] : ['-an']);
        break;
      case 'flv':
        a = ['-vf', vf, '-c:v', 'flv', '-q:v', String(QV[q])].concat(hasAudio ? ['-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', '-ac', '2'] : ['-an']);
        break;
      case 'mpeg':
        a = ['-vf', vf, '-c:v', 'mpeg2video', '-q:v', String(QV[q]), '-r', String(+opts.fps || 25)].concat(hasAudio ? ['-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2'] : ['-an'], ['-f', 'mpeg']);
        break;
      case 'gif':
        var w = +opts.gifWidth || 480, fps = +opts.fps || 10;
        a = ['-vf', 'fps=' + fps + ",scale='min(" + w + "\\,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5", '-loop', '0', '-an'];
        break;
    }
    return a;
  }

  function friendly(log) {
    var t = log.join('\n');
    if (/Invalid data found when processing input|could not find codec parameters|moov atom not found|EBML header parsing failed/i.test(t)) return 'The file could not be read. It may be damaged, incomplete or not a real media file.';
    if (/does not contain any stream|Output file .* does not contain any stream|Stream map .* matches no streams/i.test(t)) return 'The file has no audio or video stream that can be converted.';
    if (/Decoder .* not found|Unknown decoder|unsupported codec/i.test(t)) return 'This file uses a codec that the browser converter cannot decode.';
    if (/Cannot allocate memory|out of memory|OOM/i.test(t)) return 'The file is too large for your browser\'s memory. Try a shorter clip or a lower resolution.';
    var last = log.filter(function (l) { return /error|invalid|failed|not supported/i.test(l); }).slice(-1)[0];
    return 'The conversion failed' + (last ? ': ' + last.trim().slice(0, 200) : '.');
  }

  function probe(log) {
    var t = log.join('\n'), m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(t);
    return { duration: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0, video: log.some(function (l) { return /Stream #\d+:\d+.*: Video:/.test(l) && !/attached pic/.test(l); }), audio: /Stream #\d+:\d+.*: Audio:/.test(t) };
  }

  function run(task) {
    var p = queue.then(task, task);
    queue = p.catch(function () {});
    return p;
  }

  function convert(file, info, target, opts) {
    opts = opts || {};
    return run(function () {
      // ffmpeg.wasm slowly uses up its memory: start a fresh engine every few conversions,
      // and if the engine still hits an internal memory error, retry once on a fresh one.
      if (uses >= 8) cancel();
      return attempt(file, info, target, opts).catch(function (e) {
        if (!(e && e.internal)) throw e;
        return attempt(file, info, target, opts);
      });
    });
  }

  function attempt(file, info, target, opts) {
    uses++;
    return (function () {
      return load().then(function (ff) {
        var dir = '/in' + Date.now(), inName = 'input.' + (info.ext === 'tgz' ? 'bin' : info.ext);
        var real = new File([file], inName, { type: file.type });
        var spec = FC.SPECIAL[target], outExt = spec ? spec[1] : target, outName = '/out.' + outExt;
        var job = { log: [], onProgress: opts.onProgress };
        current = job;
        var mounted = false, failed = false;
        return ff.createDir(dir).then(function () {
          return ff.mount('WORKERFS', { files: [real] }, dir).then(function () { mounted = true; }, function () {
            return real.arrayBuffer().then(function (b) { return ff.writeFile(dir + '/' + inName, new Uint8Array(b)); });
          });
        }).then(function () {
          var input = dir + '/' + inName;
          // 1. probe streams (fast: ffmpeg stops after reading the header)
          job.log = [];
          // A clean probe: decode nothing (-t 0) into a null output, so ffmpeg exits normally.
          return ff.exec(['-hide_banner', '-i', input, '-t', '0', '-f', 'null', '-']).catch(function () {}).then(function () {
            var pr = probe(job.log), args;
            var isVideoIn = FC.FORMATS[info.ext].cat === 'video' || info.ext === 'gif';
            // Browser and screen recordings (WebM) claim "1k" frames per second; without a real rate FFmpeg fills the gaps with duplicates.
            if (!+opts.fps && job.log.some(function (l) { return / Video: .*\b\d+(\.\d+)?k tbr/.test(l); })) opts = Object.assign({}, opts, { fps: 30 });
            if (!pr.audio && !pr.video) throw new Error(friendly(job.log));
            var tcat = spec ? 'thumb' : FC.FORMATS[target].cat;
            if (tcat === 'audio') {
              if (!pr.audio) throw new Error('This file has no sound track, so it cannot be converted to ' + FC.label(target) + '.');
              args = ['-vn', '-sn', '-dn'].concat(audioArgs(target, opts));
              if (+opts.trimStart > 0) args = ['-ss', String(+opts.trimStart)].concat(args);
              if (+opts.trimEnd > 0) args = args.concat(['-to', String(+opts.trimEnd)]);
            } else if (tcat === 'thumb') {
              var t = Math.min(pr.duration ? pr.duration / 2 : 0, +opts.thumbAt || 1);
              if (pr.duration && t >= pr.duration) t = 0;
              // FFmpeg's JPEG encoder crashes in WebAssembly, so the frame is always taken as PNG; JPG is made by the browser.
              args = ['-ss', String(t), '-frames:v', '1', '-vf', +opts.resolution ? scaleFilter({ resolution: opts.resolution }) : 'null'];
              return exec(ff, ['-hide_banner', '-y', '-i', input].concat(args, ['-update', '1', '/out.png']), job, '/out.png', file.name, target, spec);
            } else {
              if (!pr.video) throw new Error('This file has no video picture, so it cannot be converted to ' + FC.label(target) + '.');
              args = ['-sn', '-dn', '-map', '0:v:0'].concat(pr.audio && target !== 'gif' ? ['-map', '0:a:0?'] : [], videoArgs(target, opts, pr.audio && target !== 'gif'));
              if (+opts.trimEnd > 0) args = args.concat(['-to', String(+opts.trimEnd)]);
              if (+opts.trimStart > 0) args = ['-ss', String(+opts.trimStart)].concat(args);
            }
            var pre = [], rest = args;
            if (rest[0] === '-ss') { pre = rest.slice(0, 2); rest = rest.slice(2); }
            return exec(ff, ['-hide_banner', '-y'].concat(pre, ['-i', input], rest, [outName]), job, outName, file.name, target, spec, pr);
          });
        }).catch(function (e) {
          // After any failure start a fresh engine next time, so one bad file cannot break the next conversion.
          failed = true;
          if (/RuntimeError|memory access|unreachable/i.test(e && (e.message || e))) {
            var err = new Error('The converter ran out of memory or hit an internal error on this file. Try a shorter or smaller file.');
            err.internal = true; throw err;
          }
          throw e;
        }).finally(function () {
          current = null;
          if (failed) { var dead = ff; cancel(); try { dead.terminate(); } catch (x) { /* ignore */ } return; }
          var cleanup = mounted ? ff.unmount(dir).catch(function () {}) : ff.deleteFile(dir + '/' + inName).catch(function () {});
          return cleanup.then(function () { return ff.deleteDir(dir).catch(function () {}); });
        });
      });
    })();
  }

  function exec(ff, args, job, outName, srcName, target, spec, pr) {
    job.log = [];
    return ff.exec(args).then(function (code) {
      if (code !== 0) throw new Error(friendly(job.log));
      return ff.readFile(outName);
    }).then(function (data) {
      ff.deleteFile(outName).catch(function () {});
      if (!data || !data.length) throw new Error('The conversion produced an empty file.');
      var ext = spec ? spec[1] : target, mime = spec ? spec[3] : FC.FORMATS[target].mime.split(';')[0];
      var name = FC.baseName(srcName) + (spec ? spec[2] : '') + '.' + ext, note = '';
      if (target === 'gif') note = 'Animated GIF, up to 480 px wide. GIF has no sound.';
      else if (pr && FC.FORMATS[target].cat === 'audio' && pr.video) note = 'The sound track was extracted; the picture is not included.';
      var blob = new Blob([data], { type: spec ? 'image/png' : mime });
      if (spec && ext === 'jpg') return toJpeg(blob).then(function (j) { return [{ name: name, blob: j, note: note }]; });
      return [{ name: name, blob: blob, note: note }];
    }, function (e) {
      ff.deleteFile(outName).catch(function () {});
      // ffmpeg.wasm rejects with a plain string when the engine crashes; keep that text so the caller can retry.
      if (/RuntimeError|memory access|unreachable/i.test(String(e && (e.message || e)))) throw new Error(String(e && (e.message || e)));
      throw e instanceof Error ? e : new Error(friendly(job.log));
    });
  }

  function toJpeg(png) {
    return createImageBitmap(png).then(function (bmp) {
      var c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('The picture could not be saved as JPG.')); }, 'image/jpeg', 0.92); });
    });
  }

  /** Stop the running conversion (the engine is restarted on the next use). */
  function cancel() {
    if (ff) { try { ff.terminate(); } catch (e) { /* ignore */ } }
    ff = null; ffP = null; current = null; uses = 0;
  }

  FC.engines.media = { convert: convert, load: load, cancel: cancel };
})(typeof self !== 'undefined' ? self : this);
