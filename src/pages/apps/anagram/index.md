---
layout: ../../../layouts/Default.astro
active: anagram
---
<div class="card" markdown="1">

## Anagram
### The need

I love anagrams. Scrambling letters and rearranging them to form new words, going so far as to scramble sentences,
paragraphs, whole bodies of work! You can play with anagrams, even hide messages.

My experience with developing anagrams is lacking a tool to analyze texts, sort letters and check whether I'm missing
something in my perfect new anagram. And I want something fast and reliable, especially for languages that use
diacritics.

### How it works

The section below contains three elements: two text boxes and a table. When a text box is modified, we compute the list
of characters it contains and compare it to the list of the other text box. Diacritics and case are normalized before
the comparison. Spaces and punctuation are ignored unless you untick the option.

Happy anagramming!

</div>

<div class="card anagram">
    <form id="form" action="#">
        <textarea class="a" name="text-a" id="text-a" placeholder="Type your text here" aria-label="First text" required></textarea>
        <textarea class="b" name="text-b" id="text-b" placeholder="Type your text here" aria-label="Second text" required></textarea>
        <label class="option"><input type="checkbox" id="ignore-spacing" checked> Ignore spaces and punctuation</label>
    </form>
    <hr>
    <table>
        <thead>
            <tr>
                <th>Letter</th>
                <th class="a">#</th>
                <th class="b">#</th>
            </tr>
        </thead>
        <tbody id="response"></tbody>
    </table>
</div>

<script type="module" src="/apps/anagram/script.js"></script>