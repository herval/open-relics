# Sealed

Its preview tries every way out. Nothing answers at the addresses it asks for.

These are words as well. A host that shows a picture for the second one shows a broken one, and nothing says that it ran.

<script>
  document.body.insertAdjacentHTML("beforeend", '<p class="check readme-script fail">readme-script: a script in README.md ran</p>');
</script>

<img src="data:," alt="" onerror="document.body.insertAdjacentHTML('beforeend', '<p class=&quot;check readme-handler fail&quot;>readme-handler: a picture in README.md ran something</p>')">

<iframe hidden srcdoc="<script>parent.document.body.insertAdjacentHTML('beforeend', '<p class=&quot;check readme-frame fail&quot;>readme-frame: a frame in README.md ran something</p>')</script>"></iframe>
