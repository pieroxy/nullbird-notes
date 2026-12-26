const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CopyPlugin = require('copy-webpack-plugin');

/**
 * One app, from src/{name} into dist/{name}.
 * @param pages its other pages besides index.html, each with its own bundle: ts/{page}.ts and html/{page}.html.
 */
function app(name, pages, devMode) {
  return {
    name,
    entry: {
      app: `./src/${name}/ts/index.ts`,
      ...Object.fromEntries(pages.map((page) => [page, `./src/${name}/ts/${page}.ts`])),
    },
    devtool: devMode ? 'inline-source-map' : 'source-map',
    module: {
      rules: [
        {
          test: /\.ts$/,
          include: path.resolve(__dirname, 'src'),
          use: 'ts-loader',
          exclude: /node_modules/,
        },
        {
          test: /\.s[ac]ss$/i,
          include: path.resolve(__dirname, 'src'),
          use: [
            // A file in both modes: the CSP refuses the <style> elements style-loader would inject.
            MiniCssExtractPlugin.loader,
            { loader: 'css-loader', options: { sourceMap: true } },
            { loader: 'sass-loader', options: { sourceMap: true } },
          ],
        },
      ],
    },
    resolve: {
      extensions: ['.ts', '.js'],
    },
    output: {
      filename: 'bundle-[contenthash:6].js',
      path: path.resolve(__dirname, 'dist', name),
      // Absolute: Notes' published.html is served at /p/{token}.
      publicPath: '/',
      clean: true,
    },
    plugins: [
      new HtmlWebpackPlugin({
        template: `./src/${name}/html/index.html`,
        chunks: ['app'],
      }),
      ...pages.map((page) => new HtmlWebpackPlugin({
        template: `./src/${name}/html/${page}.html`,
        filename: `${page}.html`,
        chunks: [page],
      })),
      new MiniCssExtractPlugin({
        filename: 'bundle-[contenthash:6].css',
      }),
      // Referenced by absolute URLs from index.html, so webpack wouldn't emit them on its own.
      new CopyPlugin({
        patterns: [
          { from: `src/${name}/icons`, to: 'icons', globOptions: { ignore: ['**/.DS_Store'] } },
          { from: 'src/common/licenses', to: 'licenses' },
          { from: `src/${name}/pwa/manifest.webmanifest`, to: 'manifest.webmanifest' },
          { from: 'src/common/pwa/sw.js', to: 'sw.js' },
          { from: 'src/common/compat/compat.js', to: 'compat.js' },
        ],
      }),
    ],
  };
}

module.exports = (env, argv) => {
  const devMode = argv.mode !== 'production';
  return [
    // /p/{token}: a published note, without the app (see PublishedPageServlet).
    app('notes', ['published'], devMode),
    app('tasks', [], devMode),
  ];
};
