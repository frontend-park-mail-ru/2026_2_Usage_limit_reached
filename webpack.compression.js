import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Добавляет сжатые копии хешированных скриптов и стилей после расчёта contenthash. */
export class CompressionPlugin {
  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap('CompressionPlugin', (compilation) => {
      compilation.hooks.processAssets.tap({
        name: 'CompressionPlugin',
        stage: Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_TRANSFER,
      }, () => {
        for (const { name, source, info } of compilation.getAssets()) {
          if (!info.immutable || !info.contenthash || !/\.(js|css)$/.test(name)) {
            continue;
          }

          const content = source.buffer();
          const gzip = gzipSync(content, { level: constants.Z_BEST_COMPRESSION });
          const brotli = brotliCompressSync(content, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
          });

          if (gzip.length < content.length) {
            compilation.emitAsset(`${name}.gz`, new sources.RawSource(gzip));
          }
          if (brotli.length < content.length) {
            compilation.emitAsset(`${name}.br`, new sources.RawSource(brotli));
          }
        }
      });
    });
  }
}
