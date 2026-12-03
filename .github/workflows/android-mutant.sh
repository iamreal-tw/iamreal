#!/usr/bin/env bash
# The trial of #911: an app made wrong on purpose, to see that the test of the app's own time after a submission says so.
set -euo pipefail
f=android/app/src/main/kotlin/tw/iamreal/app/home/KeptProofs.kt
case $1 in
  app-waits) # the image only once card-page was answered
    perl -0pi -e 's/(        val asked = kept\?\.cardImageVersion\n)(        val image = thread\(name = "card image"\) \{.*?\n        \}\n)(        val said = readPage\(\)\n)/$1$3$2/s' $f ;;
  app-late) # 0.6 s more each time
    perl -0pi -e 's/(        val asked = kept\?\.cardImageVersion\n)(        val image = thread)/        Thread.sleep(600)\n$1$2/' $f ;;
  app-late-first) # 1.2 s more, the first time after the app was installed
    perl -0pi -e 's/(        val asked = kept\?\.cardImageVersion\n)(        val image = thread)/        if (!lateOnce) { lateOnce = true; Thread.sleep(1_200) }\n$1$2/; s/(    private var imageRead = false\n)/    private var lateOnce = false\n$1/' $f ;;
  image-late) # 0.7 s more before the image only, with no request under way for it
    perl -0pi -e 's/(        val image = thread\(name = "card image"\) \{\n)/$1            Thread.sleep(700)\n/' $f ;;
  *) exit 0 ;;
esac
git diff --exit-code -- $f && { echo "::error::nothing was changed"; exit 1; }
exit 0
