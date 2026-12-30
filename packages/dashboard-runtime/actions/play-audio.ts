import { registerAction } from "../registry";

registerAction({
    type: "PlayAudioActionComponent",
    execute(context) {
        const audioFile = context.evalProperty<string>("audioFile");
        if (audioFile == undefined) {
            context.throwError(`Invalid Audio file property`);
            return;
        }

        // Create an AudioContext
        const audioContext = new window.AudioContext();

        // Function to play audio
        function playAudio(url: string) {
            fetch(url)
                .then(response => response.arrayBuffer())
                .then(arrayBuffer =>
                    audioContext.decodeAudioData(arrayBuffer)
                )
                .then(audioBuffer => {
                    const source = audioContext.createBufferSource();
                    source.buffer = audioBuffer;
                    source.connect(audioContext.destination);
                    source.start(0);
                })
                .catch(error =>
                    console.error("Error loading audio:", error)
                );
        }

        playAudio(audioFile);

        context.propagateValueThroughSeqout();
    }
});
