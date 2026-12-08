module fsm_core (
    input wire clk,
    input wire rst_n,
    input wire [1:0] key,
    output reg unlock,
    output reg err
);
    localparam LOCKED = 3'b000, ALARM = 3'b001, OPEN = 3'b010, K1 = 3'b011, K2 = 3'b100;
    reg [2:0] state, next_state;

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n)
            state <= LOCKED;
        else
            state <= next_state;
    end

    always @(*) begin
        next_state = state;
        case (state)
            LOCKED: begin
                if (key == 2'b00)
                    next_state = ALARM;
                else if (key == 2'b10)
                    next_state = K1;
            end
            ALARM: begin
                if (key == 2'b00)
                    next_state = LOCKED;
                else if (key == 2'b11)
                    next_state = K2;
            end
            OPEN: begin
                if (key == 2'b10)
                    next_state = K2;
            end
            K1: begin
                if (key == 2'b11)
                    next_state = ALARM;
                else if (key == 2'b01)
                    next_state = K2;
            end
            K2: begin
                if (key == 2'b11)
                    next_state = OPEN;
                else if (key == 2'b10)
                    next_state = ALARM;
            end
            default: next_state = LOCKED;
        endcase
    end

    always @(*) begin
        case (state)
            LOCKED: begin
                unlock = 1'b0;
                err = 1'b0;
            end
            ALARM: begin
                unlock = 1'b0;
                err = 1'b1;
            end
            OPEN: begin
                unlock = 1'b1;
                err = 1'b0;
            end
            K1: begin
                unlock = 1'b0;
                err = 1'b0;
            end
            K2: begin
                unlock = 1'b0;
                err = 1'b0;
            end
            default: begin
                unlock = 1'b0;
                err = 1'b0;
            end
        endcase
    end
endmodule
