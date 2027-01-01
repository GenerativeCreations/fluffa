//! Names strangers will see. This stops the plainly abusive ones; it is not moderation.

/// Refused even inside a longer word.
const ANYWHERE: &[&str] = &[
    "nigger", "nigga", "faggot", "fuck", "hitler", "heilhit", "siegheil",
    "tranny", "wetback", "whore", "blowjob", "childporn", "pedophil", "paedophil", "motherf", "asshole",
    "arsehole", "bullshit", "dickhead", "killyourself",
];
/// Refused only as a whole word, because ordinary words and names contain them.
/// Real animals and surnames (Maine Coon, blue tits, Van Dyke) are left out on purpose.
const WHOLE: &[&str] = &[
    "fag", "fags", "spic", "spics", "chink", "chinks", "gook", "gooks", "kike", "kikes", "cunt", "cunts", "rapist", "rapists", "paki", "pakis",
    "retard", "retards", "shit", "shits", "shitty", "bitch", "bitches", "slut", "sluts", "rape", "raped",
    "nazi", "nazis", "kkk", "pussy", "penis", "vagina", "porn", "shithead", "cocksucker",
    "twat", "wank", "wanker", "wankers", "cum", "anal", "pedo", "pedos", "paedo", "kys",
];

/// Invisible and direction-changing characters can hide a word or scramble the
/// text around a name. What builds an emoji stays: joiners, selectors and the
/// tags that spell out the flags of England, Scotland and Wales.
fn disruptive(c: char) -> bool {
    c.is_control() || matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}' | '\u{200c}' | '\u{200e}' | '\u{200f}'
        | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{34f}' | '\u{115f}' | '\u{1160}' | '\u{3164}' | '\u{ffa0}')
}

pub fn without_disruptive(raw: &str) -> String {
    raw.chars().filter(|&c| !disruptive(c)).collect()
}

/// Marks that sit on a letter or emoji without being read as one.
fn silent(c: char) -> bool {
    matches!(c, '\u{200d}' | '\u{300}'..='\u{36f}' | '\u{fe00}'..='\u{fe0f}' | '\u{e0000}'..='\u{e007f}')
}

/// The letter a character is standing in for, or None for a separator.
fn letter(c: char) -> Option<char> {
    Some(match c {
        '0' => 'o', '1' | '!' | '|' => 'i', '3' => 'e', '4' | '@' => 'a', '5' | '$' => 's', '7' => 't', '8' => 'b',
        // Look-alikes from Cyrillic and Greek, and fullwidth letters.
        'а' | 'А' | 'α' | 'Α' => 'a', 'е' | 'Е' | 'ε' | 'Ε' => 'e', 'і' | 'І' | 'ι' | 'Ι' => 'i',
        'о' | 'О' | 'ο' | 'Ο' => 'o', 'с' | 'С' => 'c', 'к' | 'К' | 'κ' | 'Κ' => 'k', 'ѕ' | 'Ѕ' => 's',
        'à'..='å' | 'À'..='Å' => 'a', 'è'..='ë' | 'È'..='Ë' => 'e', 'ì'..='ï' | 'Ì'..='Ï' => 'i',
        'ò'..='ö' | 'Ò'..='Ö' => 'o', 'ù'..='ü' | 'Ù'..='Ü' => 'u',
        'Ａ'..='Ｚ' => char::from(b'a' + (c as u32 - 'Ａ' as u32) as u8),
        'ａ'..='ｚ' => char::from(b'a' + (c as u32 - 'ａ' as u32) as u8),
        c if c.is_ascii_alphabetic() => c.to_ascii_lowercase(),
        c if c.is_alphabetic() => c,
        _ => return None,
    })
}

/// Cuts runs of at least `long` of one letter down to `keep`. At three,
/// "fuuuuck" is read as it sounds and ordinary double letters are untouched.
fn without_drawl(word: &str, long: usize, keep: usize) -> String {
    let letters: Vec<char> = word.chars().collect();
    letters.chunk_by(|a, b| a == b)
        .flat_map(|run| run.iter().take(if run.len() >= long { keep } else { run.len() }))
        .collect()
}

/// Digits are read both as letters ("sh1t") and as decoration ("nazi88").
pub fn is_abusive(name: &str) -> bool {
    [true, false].into_iter().any(|digits| {
        let spelled: String = name.chars().filter(|&c| !silent(c))
            .map(|c| letter(c).filter(|_| digits || !c.is_ascii_digit()).unwrap_or(' ')).collect();
        reads_as_abuse(&spelled)
    })
}

fn reads_as_abuse(spelled: &str) -> bool {
    let words: Vec<&str> = spelled.split_whitespace().collect();
    // Letters spaced out one at a time ("f u c k") are joined back into a word.
    let mut joined: Vec<String> = Vec::new();
    let mut single = false;
    for word in &words {
        let one = word.chars().count() == 1;
        match joined.last_mut() {
            Some(last) if one && single => last.push_str(word),
            _ => joined.push((*word).to_string()),
        }
        single = one;
    }
    let inside = |word: &str| ANYWHERE.iter().any(|bad| word.contains(bad));
    joined.iter().any(|word| {
        // "fuuck": with every double gone, only the words that have none can match.
        inside(&without_drawl(word, 2, 1))
            || [1, 2, 3].map(|keep| without_drawl(word, 3, keep)).iter()
                .any(|word| inside(word) || WHOLE.contains(&word.as_str()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn abusive_names_are_caught_however_they_are_spelled() {
        for name in ["fuck", "FUCK you", "xXfuckXx", "fuuuuck", "f u c k", "f.u.c.k", "sh1t", "$hit", "n1gg3r", "Hitler88", "сunt", "ｆｕｃｋ", "fuuck", "fucck", "nazi88", "cunt1", "f\u{fe0f}uck", "fu\u{308}ck", "shiiit", "fück", "niggggger", "assshole", "KKK"] {
            assert!(is_abusive(name), "{name}");
        }
    }

    #[test]
    fn ordinary_names_are_left_alone() {
        for name in ["Player", "Custom XI", "Scunthorpe", "Dickens", "Hancock", "Peacock", "Cockatoo", "Raccoons", "Analise", "Cumbria", "Essex", "Grape", "Therapist",
            "Assassin", "Titan", "Niger", "Nigeria", "Pakistan", "Spice", "Shitake", "Matsushita", "Mike", "Kiki", "Fukuda", "Class of 99", "Bass", "A B C", "Zoë", "Søren", "Иван", "小明", "🐾🐾", "Wolf 1", "Retardant", "Canal", "Nick", "Hoover", "Maine Coon", "Moby Dick", "Cock Robin", "Annals", "Agent 007", "Team 1", "Blue Tits", "Van Dyke", "Kikelomo"] {
            assert!(!is_abusive(name), "{name}");
        }
    }

    #[test]
    fn hidden_characters_are_removed_and_joined_emoji_survive() {
        assert_eq!(without_disruptive("fu\u{200b}ck"), "fuck");
        assert_eq!(without_disruptive("\u{202e}abc\n"), "abc");
        assert_eq!(without_disruptive("👩\u{200d}🚀❤\u{fe0f}"), "👩\u{200d}🚀❤\u{fe0f}");
        let scotland = "🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}";
        assert_eq!(without_disruptive(scotland), scotland);
        assert!(!is_abusive(scotland));
        assert!(is_abusive(&without_disruptive("Hitl\u{3164}er")));
    }
}
