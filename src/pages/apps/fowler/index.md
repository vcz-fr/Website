---
layout: ../../../layouts/Default.astro
active: fowler
---
<div class="card" markdown="1">

## Fowler
### The need

**Fowler** is an encryption and decryption tool using Web cryptography technologies.

It is not recommended using this tool for sensitive matters, even though it will run in your environment, even offline.
The encryption and decryption algorithms are public, which means that anyone with sufficient computing power and time
can decrypt your messages.

### How it works

To **encrypt a message**, input your encryption key and your text in the form below, then click on "Encrypt". The key
and the message will be locally encrypted. The message will be returned on the read-only box below. Clicking that box
will automatically select the text for you. Make sure your recipient receives **both the key and the encrypted
message**. Separately if possible.

To **decrypt a message**, input the encrypted text and the decryption key that have been sent to you by the sender, then
click on "Decrypt". The key and the encrypted message locally decrypted. The message will be returned on the read-only
box below. Clicking that box will automatically select the text for you, even though this should not matter.

</div>

<div class="card">
    <input id="key" type="text" placeholder="Encryption key" aria-label="Key" />
    <textarea id="message" placeholder="Type your message here" aria-label="Message"></textarea>
    <input id="action-enc" type="button" value="Encrypt!" />
    <input id="action-dec" type="button" value="Decrypt!" />
    <textarea id="response" placeholder="The response will be displayed here" aria-label="Result" readonly></textarea>
</div>

<script type="module" src="/apps/fowler/script.js"></script>
