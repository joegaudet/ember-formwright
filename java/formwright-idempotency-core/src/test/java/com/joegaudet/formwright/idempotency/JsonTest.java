package com.joegaudet.formwright.idempotency;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class JsonTest {

  @Test
  void parsesEachKindOfValue() {
    Object value = Json.parse(" {\"a\": [1, -2.5, 3e2, true, false, null], \"b\": {\"c\": \"d\"}, \"e\": \"\"} ");
    Map<String, Object> b = new LinkedHashMap<>();
    b.put("c", "d");
    Map<String, Object> expected = new LinkedHashMap<>();
    expected.put("a", Arrays.asList(1L, -2.5, 300.0, true, false, null));
    expected.put("b", b);
    expected.put("e", "");
    assertThat(value).isEqualTo(expected);
  }

  @Test
  void parsesEachEscape() {
    assertThat(Json.parse("\"\\\" \\\\ \\/ \\b \\f \\n \\r \\t \\u00fc \\ud83d\\ude00\""))
        .isEqualTo("\" \\ / \b \f \n \r \t \u00fc \ud83d\ude00");
  }

  @Test
  void keepsTextThatIsNotAscii() {
    assertThat(Json.parse("\"Café ☕\"")).isEqualTo("Café ☕");
  }

  @Test
  void refusesBadJson() {
    for (String text : List.of("", "{", "[1,]", "{\"a\" 1}", "\"open", "tru", "1 2", "{\"a\":1,}", "\"\\x\"")) {
      assertThatThrownBy(() -> Json.parse(text)).as(text).isInstanceOf(IllegalArgumentException.class);
    }
  }

  @Test
  void writesEachKindOfValue() {
    Map<String, Object> value = new LinkedHashMap<>();
    value.put("s", "a\"b\\c\n\u0001é");
    value.put("n", 201);
    value.put("l", List.of(true, false));
    value.put("z", null);
    assertThat(Json.write(value)).isEqualTo("{\"s\":\"a\\\"b\\\\c\\n\\u0001é\",\"n\":201,\"l\":[true,false],\"z\":null}");
  }

  @Test
  void writesWhatItParses() {
    String text = "{\"v\":1,\"state\":\"completed\",\"response\":{\"status\":201,\"headers\":[[\"location\",\"/orders/41\"]],\"body\":\"e30=\"}}";
    assertThat(Json.write(Json.parse(text))).isEqualTo(text);
  }
}
