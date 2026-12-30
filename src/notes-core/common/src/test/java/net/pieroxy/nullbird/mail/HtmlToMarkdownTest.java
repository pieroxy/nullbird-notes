package net.pieroxy.nullbird.mail;

import org.junit.Test;

import static org.junit.Assert.assertEquals;

/** The cases of the web app's PasteMarkdown.test.ts, as HTML, and the mail's own. */
public class HtmlToMarkdownTest {
  private static String md(String html) {
    return HtmlToMarkdown.convert(html);
  }

  @Test
  public void boldItalicStrikethroughAndLinksWithSpacesOutsideTheMarkers() {
    assertEquals("A **bold** and *italic*, ~~gone~~.", md("<p>A <b>bold </b>and <em>italic</em>, <del>gone</del>.</p>"));
    assertEquals("See [this page](https://example.com/a%28b%29).", md("<p>See <a href=\"https://example.com/a(b)\">this page</a>.</p>"));
    assertEquals("https://example.com", md("<p><a href=\"https://example.com\">https://example.com</a></p>"));
  }

  @Test
  public void linksOnlyToTheWebOrMail() {
    assertEquals("**x** click", md("<p><b>x</b> <a href=\"javascript:alert(1)\">click</a></p>"));
  }

  @Test
  public void boldAndItalicFromStyles() {
    assertEquals("**Heavy** then *slanted*", md("<b style=\"font-weight:normal;\"><p><span style=\"font-weight:700\">Heavy</span>"
        + "<span> then </span><span style=\"font-style:italic\">slanted</span></p></b>"));
    assertEquals("**A**\n\n- x\n- y", md("<b style=\"font-weight:normal\"><p><span style=\"font-weight:700\">A</span></p>"
        + "<ul><li><p>x</p></li><li><p>y</p></li></ul></b>"));
  }

  @Test
  public void listsWithTheirStartNestedAndTasks() {
    assertEquals("- One\n- Two\n  - Two and a half\n\n3. Third\n4. Fourth\n\n- [x] Done\n- [ ] To do",
        md("<ul><li>One</li><li>Two<ul><li>Two and a half</li></ul></li></ul><ol start=\"3\"><li>Third</li><li>Fourth</li></ol>"
            + "<ul><li><input type=\"checkbox\" checked> Done</li><li><input type=\"checkbox\"> To do</li></ul>"));
  }

  @Test
  public void headingsQuotesCodeRulesParagraphsAndLineBreaks() {
    assertEquals("## Title\n\nFirst line\nsecond line\n\n> Quoted\n\nRun `npm test` now\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\n---",
        md("<h2>Title</h2><p>First line<br>second line</p><blockquote><p>Quoted</p></blockquote><p>Run <code>npm test</code> now</p>"
            + "<pre><code class=\"language-js\">const a = 1;\nconst b = 2;\n</code></pre><hr>"));
  }

  @Test
  public void aTableOfDataOrOneLayingAPageOut() {
    assertEquals("| Name | Qty |\n| --- | --- |\n| Flour | 200 g |\n| a\\|b | **1** |",
        md("<table><thead><tr><th>Name</th><th>Qty</th></tr></thead><tbody><tr><td>Flour</td><td>200 g</td></tr>"
            + "<tr><td>a|b</td><td><b>1</b></td></tr></tbody></table>"));
    assertEquals("# News\n\nSide", md("<table><tr><td><h1>News</h1></td><td><p>Side</p></td></tr></table>"));
  }

  @Test
  public void textThatWouldMakeMarkdownIsEscaped() {
    assertEquals("**Note**: 2\\*3 = 6, see [1], snake_case, \\_under\\_", md("<p><b>Note</b>: 2*3 = 6, see [1], snake_case, _under_</p>"));
    assertEquals("\\# not a heading\n\n*x*", md("<p># not a heading</p><p><i>x</i></p>"));
  }

  @Test
  public void escapedOnlyWhereItCouldMakeMarkdown() {
    assertEquals("**x** ~/Downloads, \\~\\~gone\\~\\~", md("<b>x</b> ~/Downloads, ~~gone~~"));
    assertEquals("**x** ~~\\~a\\~~~", md("<b>x</b> <s>~a~</s>"));
    assertEquals("**x** [INFO] [1/3], \\[a\\](b), \\[c\\][d], \\[ \\] e", md("<b>x</b> [INFO] [1/3], [a](b), [c][d], [ ] e"));
    assertEquals("**x** [a \\[b\\] c](https://example.com)", md("<b>x</b> <a href=\"https://example.com\">a [b] c</a>"));
    assertEquals("**x** a ` b", md("<b>x</b> a ` b"));
    assertEquals("**x** a \\`b\\` c", md("<b>x</b> a `b` c"));
    assertEquals("**x** a * b, ls \\*.txt \\*.md", md("<b>x</b> a * b, ls *.txt *.md"));
    assertEquals("\\* a\n\n**b**", md("<p>* a</p><p><b>b</b></p>"));
    assertEquals("**x** C:\\dir, a\\\\\\*", md("<b>x</b> C:\\dir, a\\*"));
    assertEquals("**x** if [\\[ -f x \\]], [a \\[b\\](c)", md("<b>x</b> if [[ -f x ]], [a [b](c)"));
  }

  @Test
  public void theCharacterUsedInsideIsNoTrouble() {
    assertEquals("ab c, &#xE0001;".replace("&#xE0001;", new String(Character.toChars(0xE0001))), md("a&#xE000;b\uE000 c&#57344;, &#xE0001;"));
    assertEquals("ab", HtmlToMarkdown.escape("a\uE000b"));
  }

  /** Anyone can send a mail: none may keep the server busy. */
  @Test(timeout = 20_000)
  public void aLongLineOfWhatIsEscapedTakesNoTime() {
    for (String text : new String[] {"[a] ", "[", "]", "`a ", "* "}) md("<b>x</b> " + text.repeat(1_000_000 / text.length()));
  }

  @Test
  public void whatIsntDisplayedGoes() {
    assertEquals("Hello", md("<html><head><title>T</title><style>p{color:red}</style></head><body>"
        + "<div style=\"display: none; max-height:0\">Preview text</div><script>alert(1)</script><p>Hello</p>"
        + "<img src=\"https://example.com/track.gif\"></body></html>"));
  }

  @Test
  public void nonBreakingSpacesAndEntities() {
    assertEquals("a b & c", md("<p>a&nbsp;&nbsp;b &amp; c</p>"));
  }
}
