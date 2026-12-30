package net.pieroxy.nullbird.mail;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A mail's HTML as Markdown: what the notes' Markdown can hold is kept (bold, italic,
 * strikethrough, links, lists and tasks, headings, code, quotes, tables, paragraphs and line
 * breaks); the rest (colors, fonts, sizes, images) becomes plain text or goes, and so does what
 * isn't displayed ({@code display:none}, as a newsletter's preview text).
 * <p>
 * Ported from the web app's PasteMarkdown.ts, which converts pasted HTML: a fix here likely applies
 * there.
 */
public final class HtmlToMarkdown {
  private static final Set<String> BLOCKS = Set.of("p", "div", "section", "article", "header", "footer", "main", "aside", "nav",
      "figure", "figcaption", "address", "dl", "dt", "dd", "center", "form", "fieldset", "body", "html");
  private static final Set<String> OTHER_BLOCKS = Set.of("ul", "ol", "li", "pre", "blockquote", "table", "hr");
  private static final Set<String> SKIPPED = Set.of("script", "style", "head", "title", "meta", "link", "noscript", "template", "svg",
      "button", "select", "textarea");
  private static final Set<String> LAYOUT = Set.of("table", "ul", "ol", "pre", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6");
  private static final Pattern SAFE_LINK = Pattern.compile("^(https?:|mailto:)", Pattern.CASE_INSENSITIVE);
  private static final Pattern HEADING = Pattern.compile("h([1-6])");
  private static final Pattern SPACES = Pattern.compile("[\\s\\u00a0]+");
  private static final Pattern ESCAPED = Pattern.compile("([\\\\`*\\[\\]~])");
  /** An underscore inside a word never emphasizes: only those at a word's edge. */
  private static final Pattern EDGE_UNDERSCORE = Pattern.compile("(?<![\\p{L}\\p{N}])_|_(?![\\p{L}\\p{N}])");
  private static final Pattern LINE_START = Pattern.compile("^(\\s*)(#{1,6}\\s|[-+]\\s|>|\\d{1,9}[.)]\\s)");
  private static final Pattern LANGUAGE = Pattern.compile("(?:^|\\s)(?:language|lang)-([\\w+-]+)");

  /**
   * Before a character of plain text that could make Markdown: an escape, or none, once the whole
   * text is known (see {@link #resolveEscapes}). A private-use character, taken out of the HTML first.
   */
  private static final String MAYBE = "\uE000";
  private static final Pattern MAYBES = Pattern.compile("\uE000|&#(?:x0*e000(?![0-9a-f])|0*57344(?!\\d));?", Pattern.CASE_INSENSITIVE);
  /** In a link's text, any bracket could end it. */
  private static final Pattern MAYBE_BRACKET = Pattern.compile(MAYBE + "([\\[\\]])");

  private record Style(boolean bold, boolean italic, boolean strike) {}

  private HtmlToMarkdown() {}

  /** Parsed inert: jsoup runs nothing and loads nothing. */
  public static String convert(String html) {
    Element body = Jsoup.parse(MAYBES.matcher(html).replaceAll("")).body();
    return resolveEscapes(String.join("\n\n", blocks(body.childNodes(), new Style(false, false, false))).replaceAll("\n{3,}", "\n\n").strip());
  }

  /** A line's plain text, its characters that could make Markdown escaped, but at its start: it comes after something. */
  public static String escape(String line) {
    return resolveEscapes(markEscapes(line.replace(MAYBE, "")));
  }

  /** Plain text, its lines as they are, nothing in them read as formatting. */
  public static String escapeLines(String text) {
    List<String> lines = new ArrayList<>();
    for (String line : text.replace(MAYBE, "").split("\n", -1)) lines.add(escapeLineStart(markEscapes(line)));
    return resolveEscapes(String.join("\n", lines));
  }

  /** Plain text, its characters that could make Markdown marked (see {@link #MAYBE}). */
  private static String markEscapes(String text) {
    String marked = ESCAPED.matcher(text).replaceAll(MAYBE + "$1");
    return EDGE_UNDERSCORE.matcher(marked).replaceAll("\\\\_");
  }

  /**
   * Each {@link #MAYBE} as an escape where its character could make Markdown there, nothing where it
   * surely can't: next to what's around it in the end, the markers added included. In doubt, escaped.
   */
  private static String resolveEscapes(String marked) {
    String text = marked.replace(MAYBE, "");
    BitSet risky = riskyInContext(text);
    StringBuilder out = new StringBuilder(marked.length());
    int at = 0;
    for (int i = 0; i < marked.length(); i++) {
      if (marked.charAt(i) != MAYBE.charAt(0)) {
        out.append(marked.charAt(i));
        at++;
      } else if (needsEscape(text, at, risky)) {
        out.append('\\');
      }
    }
    return out.toString();
  }

  /** The character there; a line break before and after the text. */
  private static char charAt(String text, int at) {
    return at < 0 || at >= text.length() ? '\n' : text.charAt(at);
  }

  private static boolean isSpace(char c) {
    return Character.isWhitespace(c) || Character.isSpaceChar(c);
  }

  /** Whether the character at {@code at} could make Markdown there, unescaped. */
  private static boolean needsEscape(String text, int at, BitSet risky) {
    char before = charAt(text, at - 1);
    char after = charAt(text, at + 1);
    return switch (charAt(text, at)) {
      // Only "~~" strikes through.
      case '~' -> before == '~' || after == '~';
      // An escape only before punctuation, a hard break at a line's end.
      case '\\' -> after == '\n' || (after > ' ' && after < 127 && !Character.isLetterOrDigit(after));
      // Emphasis, but not between spaces; a list item at a line's start.
      case '*' -> !isSpace(before) || !isSpace(after) || risky.get(at);
      case '[', ']', '`' -> risky.get(at);
      default -> true;
    };
  }

  /**
   * Where the characters are that could make Markdown for what's further in their line or paragraph:
   * brackets, backticks, and a "*" that starts a line. Found for the whole text at once, going
   * through it a fixed number of times: looked for from each character, a mail made for it would
   * keep the server busy for minutes.
   */
  private static BitSet riskyInContext(String text) {
    BitSet risky = new BitSet();
    for (int from = 0; from <= text.length();) {
      int nl = text.indexOf('\n', from);
      int to = nl < 0 ? text.length() : nl;
      int start = from;
      while (start < to && isSpace(text.charAt(start))) start++;
      if (charAt(text, start) == '*') risky.set(start);
      addRiskyBrackets(text, from, to, risky);
      from = to + 1;
    }
    // Code, with another one in the same paragraph.
    List<Integer> paragraph = new ArrayList<>();
    for (int at = 0; at <= text.length(); at++) {
      if (charAt(text, at) == '`') paragraph.add(at);
      if (at < text.length() && !(text.charAt(at) == '\n' && charAt(text, at + 1) == '\n')) continue;
      if (paragraph.size() > 1) paragraph.forEach(risky::set);
      paragraph.clear();
    }
    return risky;
  }

  /**
   * In a line: a "[" inside other brackets, a link's text say, or opening a link, a reference or a
   * task; and the "]" that closes it. Escaped ones don't pair.
   */
  private static void addRiskyBrackets(String text, int from, int to, BitSet risky) {
    record Pair(int opening, int closing) {}
    Deque<Integer> opened = new ArrayDeque<>();
    List<Pair> pairs = new ArrayList<>();
    for (int at = from; at < to; at++) {
      boolean escaped = charAt(text, at - 1) == '\\';
      if (text.charAt(at) == '[') {
        boolean task = " xX".indexOf(charAt(text, at + 1)) >= 0 && charAt(text, at + 2) == ']';
        if (!opened.isEmpty() || task) risky.set(at);
        if (!escaped) opened.push(at);
      } else if (text.charAt(at) == ']' && !opened.isEmpty()) {
        pairs.add(new Pair(opened.peek(), at));
        if (!escaped) opened.pop();
      }
    }
    Deque<Integer> closed = new ArrayDeque<>();
    for (int at = to - 1; at >= from; at--) {
      boolean escaped = charAt(text, at - 1) == '\\';
      if (text.charAt(at) == ']') {
        if (!escaped) closed.push(at);
      } else if (text.charAt(at) == '[' && !closed.isEmpty()) {
        if ("([:".indexOf(charAt(text, closed.peek() + 1)) >= 0) risky.set(at);
        if (!escaped) closed.pop();
      }
    }
    for (Pair pair : pairs) if (risky.get(pair.opening())) risky.set(pair.closing());
  }

  /** At a line's start, what would make it a heading, list item, quote or rule. */
  private static String escapeLineStart(String line) {
    Matcher m = LINE_START.matcher(line);
    return m.find() ? m.group(1) + "\\" + m.group(2) + line.substring(m.end()) : line;
  }

  private static String name(Node node) {
    return node instanceof Element element ? element.normalName() : "";
  }

  private static String attr(Node node, String name) {
    return node instanceof Element element && element.hasAttr(name) ? element.attr(name) : null;
  }

  /** The declarations of an element's style attribute, by property. */
  private static Map<String, String> styleOf(Node node) {
    Map<String, String> map = new HashMap<>();
    String style = attr(node, "style");
    if (style == null) return map;
    for (String declaration : style.split(";")) {
      int at = declaration.indexOf(':');
      if (at > 0) map.put(declaration.substring(0, at).strip().toLowerCase(), declaration.substring(at + 1).strip().toLowerCase());
    }
    return map;
  }

  private static boolean isSkipped(Node node) {
    if (!(node instanceof Element)) return false;
    return SKIPPED.contains(name(node)) || "none".equals(styleOf(node).get("display"));
  }

  private static Boolean isBoldWeight(String weight) {
    if (weight == null || weight.isEmpty()) return null;
    if (weight.equals("bold") || weight.equals("bolder")) return true;
    if (weight.equals("normal") || weight.equals("lighter")) return false;
    Matcher m = Pattern.compile("^\\d+").matcher(weight);
    return m.find() ? Integer.parseInt(m.group()) >= 600 : null;
  }

  /** The element's bold, italic and strikethrough, its tag first, its style over it. */
  private static Style styled(Node node, Style ctx) {
    String name = name(node);
    Map<String, String> style = styleOf(node);
    boolean bold = ctx.bold() || name.equals("b") || name.equals("strong");
    Boolean weight = isBoldWeight(style.get("font-weight"));
    if (weight != null) bold = weight;
    boolean italic = ctx.italic() || name.equals("i") || name.equals("em");
    String fontStyle = style.get("font-style");
    if (fontStyle != null && !fontStyle.isEmpty()) italic = fontStyle.equals("italic") || fontStyle.equals("oblique");
    String decoration = style.getOrDefault("text-decoration", style.getOrDefault("text-decoration-line", ""));
    boolean strike = ctx.strike() || name.equals("s") || name.equals("del") || name.equals("strike") || decoration.contains("line-through");
    return new Style(bold, italic, strike);
  }

  /** Markers around a text, its spaces kept outside: "** bold**" wouldn't be bold. */
  private static String wrap(String text, String marker) {
    int start = 0;
    int end = text.length();
    while (start < end && Character.isWhitespace(text.charAt(start))) start++;
    while (end > start && Character.isWhitespace(text.charAt(end - 1))) end--;
    if (start == end) return text;
    return text.substring(0, start) + marker + text.substring(start, end) + marker + text.substring(end);
  }

  /** Inline content as Markdown, on one or more lines (breaks kept). */
  private static String inline(List<Node> nodes, Style ctx) {
    StringBuilder out = new StringBuilder();
    for (Node node : nodes) out.append(inlineNode(node, ctx));
    return out.toString();
  }

  private static String textContent(Node node) {
    return node instanceof Element element ? element.wholeText() : node instanceof TextNode text ? text.getWholeText() : "";
  }

  private static String inlineNode(Node node, Style ctx) {
    if (node instanceof TextNode text) {
      String collapsed = SPACES.matcher(text.getWholeText()).replaceAll(" ");
      return markEscapes(collapsed);
    }
    if (!(node instanceof Element) || isSkipped(node)) return "";
    String name = name(node);
    switch (name) {
      case "br":
        return "\n";
      case "img":
      case "input":
        return "";
      case "code":
      case "kbd":
      case "samp":
      case "tt": {
        String text = SPACES.matcher(textContent(node)).replaceAll(" ");
        if (text.isBlank()) return text;
        int longest = 0;
        Matcher runs = Pattern.compile("`+").matcher(text);
        while (runs.find()) longest = Math.max(longest, runs.group().length());
        String fence = "`".repeat(longest + 1);
        return fence + (text.startsWith("`") || text.endsWith("`") ? " " + text + " " : text) + fence;
      }
      case "a": {
        String href = attr(node, "href") == null ? "" : attr(node, "href").strip();
        String text = inline(node.childNodes(), ctx).replaceAll("\n+", " ");
        if (!SAFE_LINK.matcher(href).find()) return text;
        String url = href.replace("(", "%28").replace(")", "%29").replace(" ", "%20");
        String label = text.isBlank() ? markEscapes(href) : text.strip();
        return label.equals(markEscapes(href)) ? href : "[" + MAYBE_BRACKET.matcher(label).replaceAll("\\\\$1") + "](" + url + ")";
      }
      default: {
        Style inner = styled(node, ctx);
        String text = inline(node.childNodes(), inner);
        // Markers only where the style starts: nested bold isn't bold twice.
        if (inner.strike() && !ctx.strike()) text = mark(text, "~~");
        if (inner.italic() && !ctx.italic()) text = mark(text, "*");
        if (inner.bold() && !ctx.bold()) text = mark(text, "**");
        return text;
      }
    }
  }

  /** Each line wrapped on its own: markers don't cross a line break. */
  private static String mark(String text, String marker) {
    if (text.isBlank()) return text;
    List<String> lines = new ArrayList<>();
    for (String line : text.split("\n", -1)) lines.add(wrap(line, marker));
    return String.join("\n", lines);
  }

  /** Lines of inline content, trimmed, line starts escaped. */
  private static String paragraph(String text) {
    String[] all = text.split("\n", -1);
    List<String> lines = new ArrayList<>();
    for (int i = 0; i < all.length; i++) {
      String line = escapeLineStart(all[i].strip());
      if (!line.isEmpty() || (i > 0 && i < all.length - 1)) lines.add(line);
    }
    return String.join("\n", lines).strip();
  }

  /** Block content as Markdown blocks. */
  private static List<String> blocks(List<Node> nodes, Style ctx) {
    List<String> out = new ArrayList<>();
    List<Node> pending = new ArrayList<>();
    for (Node node : nodes) {
      if (node instanceof Element && !isBlock(node) && !isSkipped(node) && holdsBlocks(node)) {
        // An inline element around blocks: a container.
        flush(pending, out, ctx);
        out.addAll(blocks(node.childNodes(), ctx));
        continue;
      }
      if (!(node instanceof Element) || !isBlock(node)) {
        pending.add(node);
        continue;
      }
      flush(pending, out, ctx);
      out.addAll(block(node, ctx));
    }
    flush(pending, out, ctx);
    return out;
  }

  private static void flush(List<Node> pending, List<String> out, Style ctx) {
    if (pending.isEmpty()) return;
    String text = paragraph(inline(pending, ctx));
    if (!text.isEmpty()) out.add(text);
    pending.clear();
  }

  private static boolean holdsBlocks(Node node) {
    for (Node child : node.childNodes()) {
      if (child instanceof Element && (isBlock(child) || holdsBlocks(child))) return true;
    }
    return false;
  }

  private static boolean isBlock(Node node) {
    String name = name(node);
    return BLOCKS.contains(name) || HEADING.matcher(name).matches() || OTHER_BLOCKS.contains(name);
  }

  private static List<String> block(Node node, Style ctx) {
    String name = name(node);
    if (isSkipped(node)) return List.of();
    Matcher heading = HEADING.matcher(name);
    if (heading.matches()) {
      String text = inline(node.childNodes(), styled(node, ctx)).replaceAll("\\s*\n\\s*", " ").strip();
      if (text.isEmpty()) return List.of();
      return List.of("#".repeat(Integer.parseInt(heading.group(1))) + " " + text);
    }
    switch (name) {
      case "ul":
      case "ol":
        return nonEmpty(list(name.equals("ol"), start(node), node.childNodes(), ctx));
      case "li":
        // An item outside a list: an item still.
        return nonEmpty(list(false, 1, List.of(node), ctx));
      case "pre": {
        String text = textContent(node).replaceFirst("\n$", "");
        if (text.isBlank()) return List.of();
        Node code = node.childNodes().stream().filter(child -> name(child).equals("code")).findFirst().orElse(null);
        String classes = code != null && attr(code, "class") != null ? attr(code, "class") : attr(node, "class");
        Matcher language = LANGUAGE.matcher(classes == null ? "" : classes);
        int longest = 2;
        Matcher runs = Pattern.compile("(?m)^`{3,}").matcher(text);
        while (runs.find()) longest = Math.max(longest, runs.group().length());
        String fence = "`".repeat(longest + 1);
        return List.of(fence + (language.find() ? language.group(1) : "") + "\n" + text + "\n" + fence);
      }
      case "blockquote": {
        String inner = String.join("\n\n", blocks(node.childNodes(), ctx));
        if (inner.isEmpty()) return List.of();
        List<String> lines = new ArrayList<>();
        for (String line : inner.split("\n", -1)) lines.add(line.isEmpty() ? ">" : "> " + line);
        return List.of(String.join("\n", lines));
      }
      case "hr":
        return List.of("---");
      case "table":
        return table(node, ctx);
      default:
        return blocks(node.childNodes(), styled(node, ctx));
    }
  }

  private static List<String> nonEmpty(String text) {
    return text.isEmpty() ? List.of() : List.of(text);
  }

  private static int start(Node node) {
    String start = attr(node, "start");
    try {
      return start == null ? 1 : Integer.parseInt(start.strip());
    } catch (NumberFormatException e) {
      return 1;
    }
  }

  /** A list, its items' continuation lines and nested lists indented under their text. */
  private static String list(boolean ordered, int start, List<Node> children, Style ctx) {
    int number = start;
    List<String> items = new ArrayList<>();
    for (Node child : children) {
      if (!(child instanceof Element)) continue;
      String name = name(child);
      if (name.equals("ul") || name.equals("ol")) {
        // A list right in a list, as some editors write a nested one: under the previous item.
        String nested = list(name.equals("ol"), start(child), child.childNodes(), ctx);
        if (!nested.isEmpty() && !items.isEmpty()) {
          items.set(items.size() - 1, items.get(items.size() - 1) + "\n" + indent(nested, ordered ? 3 : 2));
        } else if (!nested.isEmpty()) {
          items.add(nested);
        }
        continue;
      }
      if (!name.equals("li")) continue;
      Node box = findCheckbox(child);
      String marker = (ordered ? number++ + ". " : "- ") + (box == null ? "" : attr(box, "checked") != null ? "[x] " : "[ ] ");
      String content = String.join("\n", blocks(child.childNodes(), ctx));
      if (content.isEmpty() && box == null) continue;
      items.add(marker + indent(content, marker.length()).stripLeading());
    }
    return String.join("\n", items);
  }

  private static Node findCheckbox(Node node) {
    for (Node child : node.childNodes()) {
      String name = name(child);
      if (name.equals("input") && "checkbox".equalsIgnoreCase(attr(child, "type"))) return child;
      if (name.equals("p") || name.equals("label") || name.equals("span")) {
        Node found = findCheckbox(child);
        if (found != null) return found;
      }
    }
    return null;
  }

  private static String indent(String text, int by) {
    String pad = " ".repeat(by);
    String[] lines = text.split("\n", -1);
    for (int i = 1; i < lines.length; i++) {
      if (!lines[i].isEmpty()) lines[i] = pad + lines[i];
    }
    return String.join("\n", lines);
  }

  private static List<Node> rowsOf(Node node) {
    List<Node> rows = new ArrayList<>();
    for (Node child : node.childNodes()) {
      String name = name(child);
      if (name.equals("tr")) rows.add(child);
      else if (name.equals("thead") || name.equals("tbody") || name.equals("tfoot")) rows.addAll(rowsOf(child));
    }
    return rows;
  }

  private static boolean hasLayout(Node node) {
    for (Node child : node.childNodes()) {
      if (LAYOUT.contains(name(child)) || (child instanceof Element && hasLayout(child))) return true;
    }
    return false;
  }

  /**
   * A table of data as a Markdown table, its first row the header. One laying a page out (holding
   * lists, headings, other tables…), or of one column, is just its cells' content.
   */
  private static List<String> table(Node node, Style ctx) {
    List<List<Node>> rows = new ArrayList<>();
    int width = 0;
    for (Node row : rowsOf(node)) {
      List<Node> cells = row.childNodes().stream().filter(cell -> name(cell).equals("td") || name(cell).equals("th")).toList();
      rows.add(cells);
      width = Math.max(width, cells.size());
    }
    if (width < 2 || hasLayout(node)) {
      List<String> out = new ArrayList<>();
      for (List<Node> row : rows) {
        for (Node cell : row) out.addAll(blocks(cell.childNodes(), ctx));
      }
      return out;
    }
    List<String> lines = new ArrayList<>();
    for (int r = 0; r < rows.size(); r++) {
      List<String> cells = new ArrayList<>();
      for (int i = 0; i < width; i++) {
        Node cell = i < rows.get(r).size() ? rows.get(r).get(i) : null;
        cells.add(cell == null ? "" : inline(cell.childNodes(), styled(cell, ctx)).replaceAll("\\s*\n\\s*", " ").replace("|", "\\|").strip());
      }
      lines.add("| " + String.join(" | ", cells) + " |");
      if (r == 0) lines.add("| " + String.join(" | ", java.util.Collections.nCopies(width, "---")) + " |");
    }
    return List.of(String.join("\n", lines));
  }
}
